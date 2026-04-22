import {
  Client,
  GatewayIntentBits,
  Partials,
  PermissionFlagsBits,
  SlashCommandBuilder,
  REST,
  Routes,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
  type Message,
  type ButtonInteraction,
  type ModalSubmitInteraction,
  ActivityType,
  ChannelType,
} from "discord.js";
import { GoogleGenAI } from "@google/genai";

const DISCORD_BOT_TOKEN = process.env.MTQ2NjQwODcyODkxNDgyMTE0Mg.GWhn9Y.aTUeInpprFf_Q6jtNywMnmzdCM7Q3jpT641nxU;
if (!MTQ2NjQwODcyODkxNDgyMTE0Mg.GWhn9Y.aTUeInpprFf_Q6jtNywMnmzdCM7Q3jpT641nxU) {
  process.exit(1);
}

const GEMINI_BASE_URL = process.env.AI_INTEGRATIONS_GEMINI_BASE_URL;
const GEMINI_API_KEY = process.env.AI_INTEGRATIONS_GEMINI_API_KEY;

let ai: GoogleGenAI | null = null;
if (GEMINI_BASE_URL && GEMINI_API_KEY) {
  ai = new GoogleGenAI({
    apiKey: GEMINI_API_KEY,
    httpOptions: {
      apiVersion: "",
      baseUrl: GEMINI_BASE_URL,
    },
  });
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.DirectMessages,
  ],
  partials: [Partials.Channel, Partials.Message],
});

// ─── State Maps ──────────────────────────────────────────────
const aiActiveChannels = new Set<string>();
const conversationHistory = new Map<string, Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>>();
const afkUsers = new Map<string, { reason: string; timestamp: Date }>();

interface TicketSetupState {
  title?: string;
  imageUrl?: string;
  setupMessageId?: string;
  channelId?: string;
}
interface TicketConfig {
  title: string;
  imageUrl: string;
  buttons: string[];
}
const ticketSetups = new Map<string, TicketSetupState>();
const ticketConfigs = new Map<string, TicketConfig>();

// ─── Giveaway State ───────────────────────────────────────
interface Giveaway {
  messageId: string;
  channelId: string;
  guildId: string;
  prize: string;
  maxWinners: number;
  endTime: number;
  hostId: string;
  participants: Set<string>;
  ended: boolean;
}
const activeGiveaways = new Map<string, Giveaway>(); // messageId -> Giveaway

// ─── Slash Commands ────────────────────────────────────────
const commands = [
  new SlashCommandBuilder()
    .setName("announce")
    .setDescription("Server mein announcement karo (Admin only)")
    .addStringOption((opt) =>
      opt.setName("text").setDescription("Announcement text").setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("ban")
    .setDescription("User ko server se ban karo (Admin only)")
    .addUserOption((opt) =>
      opt.setName("user").setDescription("User to ban").setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("Ban reason").setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

  new SlashCommandBuilder()
    .setName("kick")
    .setDescription("User ko server se kick karo (Admin only)")
    .addUserOption((opt) =>
      opt.setName("user").setDescription("User to kick").setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("Kick reason").setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),

  new SlashCommandBuilder()
    .setName("mute")
    .setDescription("User ko mute karo (Admin only)")
    .addUserOption((opt) =>
      opt.setName("user").setDescription("User to mute").setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName("amount").setDescription("Mute duration (e.g. 10m, 1h, 1d)").setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  new SlashCommandBuilder()
    .setName("dm")
    .setDescription("Kisi user ko DM karo (Admin only)")
    .addUserOption((opt) =>
      opt.setName("user").setDescription("User to DM").setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName("text").setDescription("Message text").setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("afk")
    .setDescription("AFK status set karo")
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("AFK reason").setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("si")
    .setDescription("Server ki information dekho"),

  new SlashCommandBuilder()
    .setName("activate")
    .setDescription("AI chat ko ek channel mein activate/deactivate karo (Admin only)")
    .addChannelOption((opt) =>
      opt.setName("channelid").setDescription("Channel jahan AI chat karega").addChannelTypes(ChannelType.GuildText).setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("deploy")
    .setDescription("Ubuntu VPS deploy karo")
    .addStringOption((opt) =>
      opt.setName("name").setDescription("VPS ka naam").setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("ticket")
    .setDescription("Ticket system manage karo")
    .addSubcommand((sub) =>
      sub.setName("setup").setDescription("Ticket panel setup karo (Admin only)")
    )
    .addSubcommand((sub) =>
      sub.setName("config").setDescription("Ticket ke 5 buttons configure karo (Admin only)")
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("gastart")
    .setDescription("Giveaway shuru karo (Admin only)")
    .addStringOption((opt) =>
      opt.setName("duration").setDescription("Duration (e.g. 30m, 1h, 2day, 7day)").setRequired(true)
    )
    .addIntegerOption((opt) =>
      opt.setName("winners").setDescription("Maximum winners (1-20)").setRequired(true).setMinValue(1).setMaxValue(20)
    )
    .addStringOption((opt) =>
      opt.setName("name").setDescription("Prize ka naam").setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("gaend")
    .setDescription("Giveaway abhi end karo (Admin only)")
    .addStringOption((opt) =>
      opt.setName("message_id").setDescription("Giveaway message ka ID").setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("greroll")
    .setDescription("Giveaway winners dobara nikaalo (Admin only)")
    .addStringOption((opt) =>
      opt.setName("message_id").setDescription("Giveaway message ka ID").setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
].map((cmd) => cmd.toJSON());

// ─── Helper: Build Setup Embed ────────────────────────────
function buildSetupEmbed(state: TicketSetupState) {
  const titleStatus = state.title ? `✅ **${state.title}**` : "❌ Set nahi kiya";
  const imageStatus = state.imageUrl ? "✅ Image set ho gayi" : "❌ Set nahi kiya";

  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle("🎫 Ticket Panel Setup")
    .setDescription("Niche diye buttons se Title aur Image set karo.\nDono set hone ke baad **Done** button aayega.")
    .addFields(
      { name: "📝 Title", value: titleStatus, inline: true },
      { name: "🖼️ Image", value: imageStatus, inline: true },
    )
    .setImage(state.imageUrl ?? null)
    .setFooter({ text: "Dono complete karo toh Done/Undo buttons aayenge" })
    .setTimestamp();
}

// ─── Helper: Build Setup Buttons ──────────────────────────
function buildSetupButtons(state: TicketSetupState) {
  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ticket_set_title")
      .setLabel("📝 Set Title")
      .setStyle(state.title ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("ticket_set_image")
      .setLabel("🖼️ Set Image")
      .setStyle(state.imageUrl ? ButtonStyle.Success : ButtonStyle.Primary),
  );

  if (state.title && state.imageUrl) {
    const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("ticket_undo")
        .setLabel("↩️ Undo (Reset)")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId("ticket_done")
        .setLabel("✅ Done")
        .setStyle(ButtonStyle.Success),
    );
    return [row1, row2];
  }
  return [row1];
}

// ─── /ticket setup ────────────────────────────────────────
async function handleTicketSetup(interaction: ChatInputCommandInteraction) {
  const guildId = interaction.guildId!;
  const state: TicketSetupState = ticketSetups.get(guildId) ?? {};
  ticketSetups.set(guildId, state);

  const embed = buildSetupEmbed(state);
  const components = buildSetupButtons(state);

  const msg = await interaction.reply({
    embeds: [embed],
    components,
    fetchReply: true,
  });

  state.setupMessageId = msg.id;
  state.channelId = interaction.channelId;
}

// ─── /ticket config ───────────────────────────────────────
async function handleTicketConfig(interaction: ChatInputCommandInteraction) {
  const guildId = interaction.guildId!;
  const setup = ticketSetups.get(guildId);

  if (!setup?.title || !setup?.imageUrl) {
    return interaction.reply({
      content: "❌ Pehle `/ticket setup` karo aur Title + Image dono set karo!",
      ephemeral: true,
    });
  }

  const modal = new ModalBuilder()
    .setCustomId("ticket_config_modal")
    .setTitle("Ticket Ke 5 Button Names");

  const inputs = [1, 2, 3, 4, 5].map((n) =>
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId(`btn_name_${n}`)
        .setLabel(`Button ${n} ka naam`)
        .setStyle(TextInputStyle.Short)
        .setPlaceholder(`e.g. General Support`)
        .setRequired(true)
        .setMaxLength(80),
    )
  );

  modal.addComponents(...inputs);
  await interaction.showModal(modal);
}

// ─── Button: Set Title ────────────────────────────────────
async function handleTicketSetTitle(interaction: ButtonInteraction) {
  const modal = new ModalBuilder()
    .setCustomId("ticket_title_modal")
    .setTitle("Ticket Panel Ka Title");

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId("title_input")
        .setLabel('Title daalo (e.g. "Support Ticket")')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder("Support Ticket")
        .setRequired(true)
        .setMaxLength(100),
    )
  );

  await interaction.showModal(modal);
}

// ─── Button: Set Image ────────────────────────────────────
async function handleTicketSetImage(interaction: ButtonInteraction) {
  const modal = new ModalBuilder()
    .setCustomId("ticket_image_modal")
    .setTitle("Ticket Panel Ki Image");

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId("image_input")
        .setLabel("Discord image link paste karo")
        .setStyle(TextInputStyle.Short)
        .setPlaceholder("https://cdn.discordapp.com/...")
        .setRequired(true),
    )
  );

  await interaction.showModal(modal);
}

// ─── Button: Undo ─────────────────────────────────────────
async function handleTicketUndo(interaction: ButtonInteraction) {
  const guildId = interaction.guildId!;
  const state: TicketSetupState = { setupMessageId: undefined, channelId: undefined };
  ticketSetups.set(guildId, state);

  const embed = buildSetupEmbed(state);
  const components = buildSetupButtons(state);

  await interaction.update({ embeds: [embed], components });
}

// ─── Button: Done ─────────────────────────────────────────
async function handleTicketDone(interaction: ButtonInteraction) {
  const guildId = interaction.guildId!;
  const setup = ticketSetups.get(guildId);

  if (!setup?.title || !setup?.imageUrl) {
    return interaction.reply({
      content: "❌ Title aur Image dono set karo pehle!",
      ephemeral: true,
    });
  }

  await interaction.update({
    embeds: [
      new EmbedBuilder()
        .setColor(0x00ff88)
        .setTitle("✅ Setup Complete!")
        .setDescription(
          `**Title:** ${setup.title}\n**Image:** Set\n\nAb \`/ticket config\` chalao aur 5 button names do — uske baad ticket panel post ho jaayega!`
        )
        .setImage(setup.imageUrl),
    ],
    components: [],
  });
}

// ─── Modal: Title Submit ───────────────────────────────────
async function handleTicketTitleModal(interaction: ModalSubmitInteraction) {
  const guildId = interaction.guildId!;
  const title = interaction.fields.getTextInputValue("title_input");
  const state = ticketSetups.get(guildId) ?? {};
  state.title = title;
  ticketSetups.set(guildId, state);

  const embed = buildSetupEmbed(state);
  const components = buildSetupButtons(state);

  await interaction.deferUpdate();

  if (state.setupMessageId && state.channelId) {
    const ch = await client.channels.fetch(state.channelId);
    if (ch?.isTextBased() && "messages" in ch) {
      const msg = await ch.messages.fetch(state.setupMessageId).catch(() => null);
      if (msg) await msg.edit({ embeds: [embed], components });
    }
  }
}

// ─── Modal: Image Submit ──────────────────────────────────
async function handleTicketImageModal(interaction: ModalSubmitInteraction) {
  const guildId = interaction.guildId!;
  const imageUrl = interaction.fields.getTextInputValue("image_input");

  const isValidUrl =
    imageUrl.startsWith("https://cdn.discordapp.com") ||
    imageUrl.startsWith("https://media.discordapp.net") ||
    imageUrl.startsWith("https://");

  if (!isValidUrl) {
    return interaction.reply({
      content: "❌ Valid image URL daalo! Discord ka CDN link use karo.",
      ephemeral: true,
    });
  }

  const state = ticketSetups.get(guildId) ?? {};
  state.imageUrl = imageUrl;
  ticketSetups.set(guildId, state);

  const embed = buildSetupEmbed(state);
  const components = buildSetupButtons(state);

  await interaction.deferUpdate();

  if (state.setupMessageId && state.channelId) {
    const ch = await client.channels.fetch(state.channelId);
    if (ch?.isTextBased() && "messages" in ch) {
      const msg = await ch.messages.fetch(state.setupMessageId).catch(() => null);
      if (msg) await msg.edit({ embeds: [embed], components });
    }
  }
}

// ─── Modal: Config (5 buttons) ────────────────────────────
async function handleTicketConfigModal(interaction: ModalSubmitInteraction) {
  const guildId = interaction.guildId!;
  const setup = ticketSetups.get(guildId);

  if (!setup?.title || !setup?.imageUrl) {
    return interaction.reply({
      content: "❌ Pehle `/ticket setup` properly complete karo!",
      ephemeral: true,
    });
  }

  const buttons = [1, 2, 3, 4, 5].map((n) =>
    interaction.fields.getTextInputValue(`btn_name_${n}`)
  );

  const config: TicketConfig = {
    title: setup.title,
    imageUrl: setup.imageUrl,
    buttons,
  };
  ticketConfigs.set(guildId, config);

  // Build ticket panel embed
  const panelEmbed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`🎫 ${config.title}`)
    .setDescription(
      "Niche apni category ka button dabao aur ticket open karo!\n\nHamari team jald se jald aapki madad karegi."
    )
    .setImage(config.imageUrl)
    .setFooter({ text: "Support System" })
    .setTimestamp();

  // Build 5 ticket buttons (max 5 per row)
  const ticketBtns = config.buttons.map((name, i) =>
    new ButtonBuilder()
      .setCustomId(`open_ticket_${i}`)
      .setLabel(name)
      .setStyle(ButtonStyle.Primary)
  );

  const btnRow = new ActionRowBuilder<ButtonBuilder>().addComponents(...ticketBtns);

  await interaction.reply({
    content: "✅ **Ticket Panel ready hai!** Ye message members ko dikhega:",
    embeds: [panelEmbed],
    components: [btnRow],
  });
}

// ─── Button: Open Ticket ──────────────────────────────────
async function handleOpenTicket(interaction: ButtonInteraction, btnIndex: number) {
  const guildId = interaction.guildId!;
  const guild = interaction.guild!;
  const config = ticketConfigs.get(guildId);
  const categoryName = config?.buttons[btnIndex] ?? `Ticket ${btnIndex + 1}`;

  await interaction.deferReply({ ephemeral: true });

  // Check if user already has an open ticket
  const existing = guild.channels.cache.find(
    (ch) =>
      ch.name === `ticket-${interaction.user.username.toLowerCase()}` &&
      ch.type === ChannelType.GuildText
  );
  if (existing) {
    return interaction.editReply({
      content: `❌ Aapka ek ticket pehle se open hai: <#${existing.id}>`,
    });
  }

  try {
    const ticketChannel = await guild.channels.create({
      name: `ticket-${interaction.user.username}`,
      type: ChannelType.GuildText,
      permissionOverwrites: [
        {
          id: guild.roles.everyone,
          deny: [PermissionFlagsBits.ViewChannel],
        },
        {
          id: interaction.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
          ],
        },
      ],
    });

    const closeRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("close_ticket")
        .setLabel("🔒 Ticket Close Karo")
        .setStyle(ButtonStyle.Danger)
    );

    await ticketChannel.send({
      embeds: [
        new EmbedBuilder()
          .setColor(0x5865f2)
          .setTitle(`🎫 ${categoryName} — Ticket`)
          .setDescription(
            `Aapka swagat hai <@${interaction.user.id}>!\n\n` +
            `**Category:** ${categoryName}\n` +
            `Apni problem yahan likhein — hamar team jald aayegi.`
          )
          .setFooter({ text: "Ticket close karne ke liye niche button dabao" })
          .setTimestamp(),
      ],
      components: [closeRow],
    });

    await interaction.editReply({
      content: `✅ Aapka ticket ban gaya: <#${ticketChannel.id}>`,
    });
  } catch {
    await interaction.editReply({
      content: "❌ Ticket channel nahi bana. Bot ko Manage Channels permission chahiye.",
    });
  }
}

// ─── Button: Close Ticket ────────────────────────────────
async function handleCloseTicket(interaction: ButtonInteraction) {
  await interaction.reply({
    content: "🔒 Ticket 5 seconds mein close ho jaayega...",
  });
  setTimeout(async () => {
    try {
      await interaction.channel?.delete();
    } catch {
      // channel may already be deleted
    }
  }, 5000);
}

// ─── Giveaway Helpers ─────────────────────────────────────
function parseGiveawayDuration(str: string): number | null {
  // Accepts: 30m, 1h, 2h, 1day, 2day, 7day, 1d, 10s etc.
  const clean = str.trim().toLowerCase().replace("days", "d").replace("day", "d").replace("hours", "h").replace("hour", "h").replace("mins", "m").replace("min", "m");
  const match = clean.match(/^(\d+)(s|m|h|d)$/);
  if (!match) return null;
  const val = parseInt(match[1]);
  const unit = match[2];
  const map: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
  return val * map[unit];
}

function formatTimeLeft(ms: number): string {
  if (ms <= 0) return "Khatam!";
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const parts: string[] = [];
  if (d > 0) parts.push(`${d} din`);
  if (h > 0) parts.push(`${h} ghante`);
  if (m > 0) parts.push(`${m} minute`);
  if (s > 0 && d === 0) parts.push(`${s} second`);
  return parts.join(", ");
}

function buildGiveawayEmbed(gw: Giveaway): EmbedBuilder {
  const timeLeft = gw.endTime - Date.now();
  const ended = gw.ended || timeLeft <= 0;

  return new EmbedBuilder()
    .setColor(ended ? 0x808080 : 0xff6b6b)
    .setTitle(`🎉 GIVEAWAY — ${gw.prize}`)
    .setDescription(
      ended
        ? "**Giveaway khatam ho gayi!**\nWinners ka announcement dekho niche."
        : `React karo 🎉 button dabake participate karo!\n\n**Time Left:** ${formatTimeLeft(timeLeft)}`
    )
    .addFields(
      { name: "🏆 Winners", value: `${gw.maxWinners}`, inline: true },
      { name: "👥 Entries", value: `${gw.participants.size}`, inline: true },
      { name: "🎯 Hosted by", value: `<@${gw.hostId}>`, inline: true },
      { name: "⏰ Ends at", value: `<t:${Math.floor(gw.endTime / 1000)}:R>`, inline: true },
    )
    .setFooter({ text: ended ? "Giveaway ended" : "🎉 Button dabao participate karne ke liye" })
    .setTimestamp();
}

async function endGiveaway(gw: Giveaway): Promise<void> {
  if (gw.ended) return;
  gw.ended = true;

  try {
    const channel = await client.channels.fetch(gw.channelId);
    if (!channel?.isTextBased() || !("messages" in channel)) return;

    const msg = await channel.messages.fetch(gw.messageId).catch(() => null);
    if (!msg) return;

    const participants = [...gw.participants];
    let winnerText: string;

    if (participants.length === 0) {
      winnerText = "❌ Koi bhi participate nahi kiya!";
    } else {
      // Pick random winners
      const shuffled = participants.sort(() => Math.random() - 0.5);
      const winners = shuffled.slice(0, Math.min(gw.maxWinners, participants.length));
      winnerText = winners.map((id) => `<@${id}>`).join(", ");
    }

    // Edit giveaway message
    const endedEmbed = buildGiveawayEmbed(gw);
    const disabledRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`ga_join_${gw.messageId}`)
        .setLabel(`🎉 Participate (${gw.participants.size})`)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true),
    );
    await msg.edit({ embeds: [endedEmbed], components: [disabledRow] });

    // Send winner announcement
    await channel.send({
      embeds: [
        new EmbedBuilder()
          .setColor(0xffd700)
          .setTitle("🎊 Giveaway Results!")
          .setDescription(`**Prize:** ${gw.prize}\n**Winners:** ${winnerText}`)
          .addFields(
            { name: "Total Entries", value: `${gw.participants.size}`, inline: true },
            { name: "Hosted by", value: `<@${gw.hostId}>`, inline: true },
          )
          .setFooter({ text: `Reroll ke liye /greroll message_id:${gw.messageId}` })
          .setTimestamp(),
      ],
    });
  } catch (err) {
    console.error("Giveaway end error:", err);
  }
}

async function handleGaStart(interaction: ChatInputCommandInteraction) {
  const durationStr = interaction.options.getString("duration", true);
  const maxWinners = interaction.options.getInteger("winners", true);
  const prize = interaction.options.getString("name", true);

  const ms = parseGiveawayDuration(durationStr);
  if (!ms || ms < 10_000) {
    return interaction.reply({
      content: "❌ Invalid duration! Examples: `30m`, `1h`, `2day`, `7day`",
      ephemeral: true,
    });
  }
  if (ms > 30 * 86_400_000) {
    return interaction.reply({ content: "❌ Maximum 30 din ka giveaway ho sakta hai.", ephemeral: true });
  }

  const endTime = Date.now() + ms;

  const gw: Giveaway = {
    messageId: "",
    channelId: interaction.channelId,
    guildId: interaction.guildId!,
    prize,
    maxWinners,
    endTime,
    hostId: interaction.user.id,
    participants: new Set(),
    ended: false,
  };

  const embed = buildGiveawayEmbed(gw);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("ga_join_placeholder")
      .setLabel("🎉 Participate (0)")
      .setStyle(ButtonStyle.Primary),
  );

  const msg = await interaction.reply({ embeds: [embed], components: [row], fetchReply: true });
  gw.messageId = msg.id;

  // Update customId with real messageId
  const realRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`ga_join_${msg.id}`)
      .setLabel("🎉 Participate (0)")
      .setStyle(ButtonStyle.Primary),
  );
  await msg.edit({ components: [realRow] });

  activeGiveaways.set(msg.id, gw);

  // Schedule auto-end
  setTimeout(() => endGiveaway(gw), ms);

  console.log(`Giveaway started: "${prize}" for ${formatTimeLeft(ms)}`);
}

async function handleGaEnd(interaction: ChatInputCommandInteraction) {
  const msgId = interaction.options.getString("message_id", true).trim();
  const gw = activeGiveaways.get(msgId);

  if (!gw) {
    return interaction.reply({ content: "❌ Ye giveaway nahi mila! Message ID check karo.", ephemeral: true });
  }
  if (gw.ended) {
    return interaction.reply({ content: "❌ Ye giveaway pehle se khatam ho chuka hai.", ephemeral: true });
  }

  await interaction.deferReply({ ephemeral: true });
  await endGiveaway(gw);
  await interaction.editReply({ content: "✅ Giveaway end kar diya!" });
}

async function handleGreroll(interaction: ChatInputCommandInteraction) {
  const msgId = interaction.options.getString("message_id", true).trim();
  const gw = activeGiveaways.get(msgId);

  if (!gw) {
    return interaction.reply({ content: "❌ Ye giveaway nahi mila! Message ID check karo.", ephemeral: true });
  }

  const participants = [...gw.participants];
  if (participants.length === 0) {
    return interaction.reply({ content: "❌ Koi participants nahi the!", ephemeral: true });
  }

  const shuffled = participants.sort(() => Math.random() - 0.5);
  const newWinners = shuffled.slice(0, Math.min(gw.maxWinners, participants.length));
  const winnerText = newWinners.map((id) => `<@${id}>`).join(", ");

  await interaction.reply({
    embeds: [
      new EmbedBuilder()
        .setColor(0xffd700)
        .setTitle("🔄 Giveaway Rerolled!")
        .setDescription(`**Prize:** ${gw.prize}\n**Naye Winners:** ${winnerText}`)
        .setTimestamp(),
    ],
  });
}

async function handleGaJoin(interaction: ButtonInteraction, messageId: string) {
  const gw = activeGiveaways.get(messageId);

  if (!gw) {
    return interaction.reply({ content: "❌ Ye giveaway exist nahi karta.", ephemeral: true });
  }
  if (gw.ended || Date.now() >= gw.endTime) {
    return interaction.reply({ content: "❌ Ye giveaway khatam ho chuki hai!", ephemeral: true });
  }
  if (interaction.user.id === gw.hostId) {
    return interaction.reply({ content: "❌ Tum khud apne giveaway mein participate nahi kar sakte!", ephemeral: true });
  }

  if (gw.participants.has(interaction.user.id)) {
    // Remove - user wants to leave
    gw.participants.delete(interaction.user.id);
    await interaction.reply({ content: "✅ Aap giveaway se **bahar** ho gaye!", ephemeral: true });
  } else {
    // Add - user wants to join
    gw.participants.add(interaction.user.id);
    await interaction.reply({ content: "🎉 Aap giveaway mein **shamil** ho gaye! Best of luck!", ephemeral: true });
  }

  // Update button count
  const updatedRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`ga_join_${messageId}`)
      .setLabel(`🎉 Participate (${gw.participants.size})`)
      .setStyle(ButtonStyle.Primary),
  );
  const updatedEmbed = buildGiveawayEmbed(gw);
  await interaction.message.edit({ embeds: [updatedEmbed], components: [updatedRow] });
}

// ─── Existing Command Handlers ────────────────────────────
async function parseDuration(str: string): Promise<number | null> {
  const match = str.match(/^(\d+)(s|m|h|d)$/i);
  if (!match) return null;
  const val = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return val * multipliers[unit];
}

function formatDuration(ms: number): string {
  if (ms < 60000) return `${Math.floor(ms / 1000)} second`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)} minute`;
  if (ms < 86400000) return `${Math.floor(ms / 3600000)} ghante`;
  return `${Math.floor(ms / 86400000)} din`;
}

async function handleAnnounce(interaction: ChatInputCommandInteraction) {
  const text = interaction.options.getString("text", true);
  const embed = new EmbedBuilder()
    .setColor(0xffa500)
    .setTitle("📢 Announcement")
    .setDescription(text)
    .setFooter({ text: `By ${interaction.user.tag}` })
    .setTimestamp();
  await interaction.reply({ embeds: [embed] });
}

async function handleBan(interaction: ChatInputCommandInteraction) {
  const targetUser = interaction.options.getUser("user", true);
  const reason = interaction.options.getString("reason") ?? "Koi reason nahi diya";
  const guild = interaction.guild;
  if (!guild) return interaction.reply({ content: "Ye command sirf server mein kaam karta hai.", ephemeral: true });
  try {
    const member = await guild.members.fetch(targetUser.id);
    await member.ban({ reason });
    const embed = new EmbedBuilder()
      .setColor(0xff0000).setTitle("🔨 User Banned")
      .addFields(
        { name: "User", value: targetUser.tag, inline: true },
        { name: "Reason", value: reason, inline: true },
        { name: "By", value: interaction.user.tag, inline: true }
      ).setTimestamp();
    await interaction.reply({ embeds: [embed] });
  } catch {
    await interaction.reply({ content: "❌ Ban karne mein problem aayi.", ephemeral: true });
  }
}

async function handleKick(interaction: ChatInputCommandInteraction) {
  const targetUser = interaction.options.getUser("user", true);
  const reason = interaction.options.getString("reason") ?? "Koi reason nahi diya";
  const guild = interaction.guild;
  if (!guild) return interaction.reply({ content: "Ye command sirf server mein kaam karta hai.", ephemeral: true });
  try {
    const member = await guild.members.fetch(targetUser.id);
    await member.kick(reason);
    const embed = new EmbedBuilder()
      .setColor(0xff6600).setTitle("👢 User Kicked")
      .addFields(
        { name: "User", value: targetUser.tag, inline: true },
        { name: "Reason", value: reason, inline: true },
        { name: "By", value: interaction.user.tag, inline: true }
      ).setTimestamp();
    await interaction.reply({ embeds: [embed] });
  } catch {
    await interaction.reply({ content: "❌ Kick karne mein problem aayi.", ephemeral: true });
  }
}

async function handleMute(interaction: ChatInputCommandInteraction) {
  const targetUser = interaction.options.getUser("user", true);
  const amountStr = interaction.options.getString("amount", true);
  const guild = interaction.guild;
  if (!guild) return interaction.reply({ content: "Ye command sirf server mein kaam karta hai.", ephemeral: true });
  const ms = await parseDuration(amountStr);
  if (!ms) return interaction.reply({ content: "❌ Invalid duration! Format: 10m, 1h, 2d, 30s", ephemeral: true });
  if (ms > 28 * 24 * 60 * 60 * 1000) return interaction.reply({ content: "❌ Max 28 din.", ephemeral: true });
  try {
    const member = await guild.members.fetch(targetUser.id);
    await member.timeout(ms, `Muted by ${interaction.user.tag}`);
    const embed = new EmbedBuilder()
      .setColor(0xffcc00).setTitle("🔇 User Muted")
      .addFields(
        { name: "User", value: targetUser.tag, inline: true },
        { name: "Duration", value: formatDuration(ms), inline: true },
        { name: "By", value: interaction.user.tag, inline: true }
      ).setTimestamp();
    await interaction.reply({ embeds: [embed] });
  } catch {
    await interaction.reply({ content: "❌ Mute nahi ho saka. Moderate Members permission chahiye.", ephemeral: true });
  }
}

async function handleDm(interaction: ChatInputCommandInteraction) {
  const targetUser = interaction.options.getUser("user", true);
  const text = interaction.options.getString("text", true);
  try {
    await targetUser.send({
      embeds: [
        new EmbedBuilder()
          .setColor(0x5865f2).setTitle("📩 Admin Message")
          .setDescription(text)
          .setFooter({ text: `Server: ${interaction.guild?.name ?? "Unknown"}` })
          .setTimestamp(),
      ],
    });
    await interaction.reply({ content: `✅ DM bhej diya **${targetUser.tag}** ko!`, ephemeral: true });
  } catch {
    await interaction.reply({ content: "❌ DM nahi bheja. User ne DMs band kar rakhe hain.", ephemeral: true });
  }
}

async function handleAfk(interaction: ChatInputCommandInteraction) {
  const reason = interaction.options.getString("reason") ?? "AFK";
  afkUsers.set(interaction.user.id, { reason, timestamp: new Date() });
  const embed = new EmbedBuilder()
    .setColor(0x808080).setTitle("💤 AFK Set")
    .setDescription(`**${interaction.user.tag}** ab AFK hai`)
    .addFields({ name: "Reason", value: reason })
    .setTimestamp();
  await interaction.reply({ embeds: [embed] });
}

async function handleSi(interaction: ChatInputCommandInteraction) {
  const guild = interaction.guild;
  if (!guild) return interaction.reply({ content: "Server mein hi chalao.", ephemeral: true });
  await guild.fetch();
  const owner = await guild.fetchOwner();
  const embed = new EmbedBuilder()
    .setColor(0x00bfff).setTitle(`🖥️ ${guild.name} — Server Info`)
    .setThumbnail(guild.iconURL())
    .addFields(
      { name: "👑 Owner", value: owner.user.tag, inline: true },
      { name: "👥 Members", value: guild.memberCount.toString(), inline: true },
      { name: "📅 Created", value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:R>`, inline: true },
      { name: "💬 Channels", value: guild.channels.cache.size.toString(), inline: true },
      { name: "🎭 Roles", value: guild.roles.cache.size.toString(), inline: true },
      { name: "🌍 Region", value: guild.preferredLocale, inline: true },
      { name: "🤖 AI Channels", value: (() => {
        const active = guild.channels.cache.filter((c) => aiActiveChannels.has(c.id));
        return active.size > 0 ? active.map((c) => `<#${c.id}>`).join(", ").slice(0, 1024) : "❌ Koi nahi";
      })(), inline: true },
      { name: "📋 Server ID", value: guild.id, inline: true },
      { name: "🔰 Boost Level", value: `Level ${guild.premiumTier}`, inline: true }
    ).setTimestamp();
  await interaction.reply({ embeds: [embed] });
}

async function handleDeploy(interaction: ChatInputCommandInteraction) {
  const name = interaction.options.getString("name", true);
  const safeName = name.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  const embed = new EmbedBuilder()
    .setColor(0x00ff88).setTitle("🚀 VPS Deploy Information")
    .setDescription(`**${name}** ke liye Ubuntu VPS deploy karne ke steps:`)
    .addFields(
      { name: "Step 1 — Server Providers", value: "• [DigitalOcean](https://digitalocean.com) — $4/mo\n• [Vultr](https://vultr.com) — $2.50/mo\n• [Hetzner](https://hetzner.com) — €3.29/mo\n• [AWS EC2](https://aws.amazon.com/ec2/) — Free tier" },
      { name: "Step 2 — Ubuntu Setup", value: `\`\`\`bash\n# VPS: ${safeName}\nsudo apt update && sudo apt upgrade -y\nsudo apt install -y curl wget git ufw\nufw allow OpenSSH && ufw enable\n\`\`\`` },
      { name: "Step 3 — Node.js", value: "```bash\ncurl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -\nsudo apt install -y nodejs\n```" },
      { name: "Step 4 — PM2", value: `\`\`\`bash\nnpm install -g pm2\npm2 start app.js --name ${safeName}\npm2 save && pm2 startup\n\`\`\`` },
    ).setTimestamp();
  await interaction.reply({ embeds: [embed] });
}

async function handleActivate(interaction: ChatInputCommandInteraction): Promise<void> {
  const channel = interaction.options.getChannel("channelid", true);
  if (channel.type !== ChannelType.GuildText) {
    await interaction.reply({ content: "❌ Sirf text channel allowed hai.", ephemeral: true });
    return;
  }
  if (aiActiveChannels.has(channel.id)) {
    aiActiveChannels.delete(channel.id);
    await interaction.reply({ content: `❌ <#${channel.id}> mein AI chat **deactivate** ho gaya.`, ephemeral: true });
  } else {
    aiActiveChannels.add(channel.id);
    await interaction.reply({ content: `✅ <#${channel.id}> mein AI chat **activate** ho gaya! Ab is channel ki har message ka jawab AI dega.`, ephemeral: true });
  }
}

async function askGemini(channelId: string, userId: string, userMessage: string): Promise<string> {
  if (!ai) return "❌ AI mode setup nahi hua.";
  const histKey = `${channelId}-${userId}`;
  if (!conversationHistory.has(histKey)) conversationHistory.set(histKey, []);
  const history = conversationHistory.get(histKey)!;
  history.push({ role: "user", parts: [{ text: userMessage }] });
  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: history,
      config: {
        maxOutputTokens: 1024,
        systemInstruction: "Tum ek helpful Discord bot ho. Seedha aur short jawab do. Hinglish (Hindi + English mix) mein baat karo.",
      },
    });
    const replyText = response.text ?? "Kuch samajh nahi aaya, dobara puchho.";
    history.push({ role: "model", parts: [{ text: replyText }] });
    if (history.length > 20) conversationHistory.set(histKey, history.slice(-20));
    return replyText;
  } catch (err) {
    console.error("Gemini error:", err);
    return "❌ AI se response nahi mila. Baad mein try karo.";
  }
}

// ─── Bot Ready ─────────────────────────────────────────────
client.once("ready", async () => {
  console.log(`✅ Bot ready: ${client.user?.tag}`);
  client.user?.setActivity("Commands ke liye / use karo", { type: ActivityType.Watching });
  const rest = new REST({ version: "10" }).setToken(DISCORD_BOT_TOKEN!);
  try {
    console.log("Slash commands register ho rahe hain...");
    await rest.put(Routes.applicationCommands(client.user!.id), { body: commands });
    console.log("✅ Slash commands registered!");
  } catch (err) {
    console.error("Commands register karne mein error:", err);
  }
});

// ─── Interaction Handler ───────────────────────────────────
client.on("interactionCreate", async (interaction) => {
  // ── Slash Commands ──
  if (interaction.isChatInputCommand()) {
    const name = interaction.commandName;
    try {
      if (name === "announce") await handleAnnounce(interaction);
      else if (name === "ban") await handleBan(interaction);
      else if (name === "kick") await handleKick(interaction);
      else if (name === "mute") await handleMute(interaction);
      else if (name === "dm") await handleDm(interaction);
      else if (name === "afk") await handleAfk(interaction);
      else if (name === "si") await handleSi(interaction);
      else if (name === "activate") await handleActivate(interaction);
      else if (name === "deploy") await handleDeploy(interaction);
      else if (name === "ticket") {
        const sub = interaction.options.getSubcommand();
        if (sub === "setup") await handleTicketSetup(interaction);
        else if (sub === "config") await handleTicketConfig(interaction);
      }
      else if (name === "gastart") await handleGaStart(interaction);
      else if (name === "gaend") await handleGaEnd(interaction);
      else if (name === "greroll") await handleGreroll(interaction);
    } catch (err) {
      console.error(`Error in /${name}:`, err);
      const errMsg = { content: "❌ Command mein kuch gadbad ho gayi!", ephemeral: true };
      if (interaction.replied || interaction.deferred) await interaction.followUp(errMsg);
      else await interaction.reply(errMsg);
    }
    return;
  }

  // ── Button Interactions ──
  if (interaction.isButton()) {
    const btn = interaction as ButtonInteraction;
    const id = btn.customId;
    try {
      if (id === "ticket_set_title") await handleTicketSetTitle(btn);
      else if (id === "ticket_set_image") await handleTicketSetImage(btn);
      else if (id === "ticket_undo") await handleTicketUndo(btn);
      else if (id === "ticket_done") await handleTicketDone(btn);
      else if (id === "close_ticket") await handleCloseTicket(btn);
      else if (id.startsWith("open_ticket_")) {
        const idx = parseInt(id.replace("open_ticket_", ""));
        await handleOpenTicket(btn, idx);
      }
      else if (id.startsWith("ga_join_")) {
        const msgId = id.replace("ga_join_", "");
        await handleGaJoin(btn, msgId);
      }
    } catch (err) {
      console.error(`Button error [${id}]:`, err);
      if (!btn.replied && !btn.deferred) {
        await btn.reply({ content: "❌ Kuch gadbad ho gayi!", ephemeral: true });
      }
    }
    return;
  }

  // ── Modal Submissions ──
  if (interaction.isModalSubmit()) {
    const modal = interaction as ModalSubmitInteraction;
    const id = modal.customId;
    try {
      if (id === "ticket_title_modal") await handleTicketTitleModal(modal);
      else if (id === "ticket_image_modal") await handleTicketImageModal(modal);
      else if (id === "ticket_config_modal") await handleTicketConfigModal(modal);
    } catch (err) {
      console.error(`Modal error [${id}]:`, err);
      if (!modal.replied && !modal.deferred) {
        await modal.reply({ content: "❌ Kuch gadbad ho gayi!", ephemeral: true });
      }
    }
    return;
  }
});

// ─── Message Handler ───────────────────────────────────────
client.on("messageCreate", async (message: Message) => {
  if (message.author.bot) return;
  const guildId = message.guild?.id;

  if (guildId && aiActiveChannels.has(message.channelId) && !message.content.startsWith("/")) {
    if (message.content.trim() === "") return;
    if (message.channel.isSendable()) await message.channel.sendTyping();
    const reply = await askGemini(message.channelId, message.author.id, message.content);
    await message.reply(reply);
    return;
  }

  if (afkUsers.has(message.author.id)) {
    afkUsers.delete(message.author.id);
    await message.reply(`✅ **${message.author.username}** wapas aa gaya! AFK hat gayi.`);
  }

  const mentionedAfkUsers = message.mentions.users.filter((u) => afkUsers.has(u.id));
  for (const [, user] of mentionedAfkUsers) {
    const afkData = afkUsers.get(user.id)!;
    const timeAgo = Math.floor((Date.now() - afkData.timestamp.getTime()) / 60000);
    await message.reply(`💤 **${user.username}** abhi AFK hai — *${afkData.reason}* (${timeAgo} minute pehle se)`);
  }
});

client.login(MTQ2NjQwODcyODkxNDgyMTE0Mg.GWhn9Y.aTUeInpprFf_Q6jtNywMnmzdCM7Q3jpT641nxU);
