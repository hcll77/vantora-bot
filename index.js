require('dotenv').config();
const {
  Client, GatewayIntentBits, Partials, EmbedBuilder, AuditLogEvent,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType,
  PermissionFlagsBits, Events, AttachmentBuilder, SlashCommandBuilder, StringSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const path = require('path');
const fs = require('fs');
const { setupAutomod, removeAutomod } = require('./automod');
// نسخة بدون نظام اشتراكات: كل الميزات مفتوحة
const premium = { isPremium: () => true, commands: [], names: new Set(), handle: async () => {}, startExpiryCheck: () => {} };

const cfg = {
  token: process.env.TOKEN,
  memberRole: process.env.MEMBER_ROLE_ID,
  botRole: process.env.BOT_ROLE_ID,
  logChannel: process.env.LOG_CHANNEL_ID,
  welcomeChannel: process.env.WELCOME_CHANNEL_ID,
  rulesChannel: process.env.RULES_CHANNEL_ID,
  chatChannel: process.env.CHAT_CHANNEL_ID,
  ticketCategory: process.env.TICKET_CATEGORY_ID,
  supportRole: process.env.SUPPORT_ROLE_ID,
  levelChannel: process.env.LEVEL_CHANNEL_ID,
  tempVoice: process.env.TEMP_VOICE_CREATE_ID, // روم "أنشئ روم"
};

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildEmojisAndStickers,
    GatewayIntentBits.GuildInvites,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.GuildMember],
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const C = { red: 0xed4245, green: 0x57f287, yellow: 0xfee75c, blue: 0x5865f2, orange: 0xe67e22 };

/* ===================== أدوات مساعدة ===================== */

/* ===================== نظام اللوق (أقسام + سجل للوحة) ===================== */

const LOG_FILE = path.join(__dirname, 'logs.json');
const LOG_HIST_FILE = path.join(__dirname, 'logs-history.json');
const LOG_HIST_MAX = 150; // عدد الأحداث المحفوظة لكل سيرفر

const LOG_CATS = [
  { key: 'members',  label: '👥 الأعضاء',          desc: 'دخول وخروج الأعضاء، تغيير اللقب، إعطاء/إزالة الرتب' },
  { key: 'mod',      label: '🔨 الإدارة',          desc: 'طرد، حظر، إلغاء حظر، تايم أوت، الحماية والفلات' },
  { key: 'messages', label: '💬 الرسائل',          desc: 'حذف وتعديل الرسائل' },
  { key: 'voice',    label: '🔊 الصوت',            desc: 'دخول وخروج ونقل الأعضاء بالرومات الصوتية' },
  { key: 'channels', label: '📁 الرومات',          desc: 'إنشاء وحذف وتعديل الرومات وصلاحياتها' },
  { key: 'roles',    label: '🎭 الرتب',            desc: 'إنشاء وحذف وتعديل الرتب نفسها' },
  { key: 'server',   label: '⚙️ السيرفر',          desc: 'إعدادات السيرفر، الإيموجي، الملصقات، الدعوات' },
  { key: 'tickets',  label: '🎫 التذاكر',          desc: 'فتح وإغلاق التذاكر' },
];
// أحداث اللوق: لكل حدث تفعيل + روم خاص + لون (c = اللون الافتراضي)
const LOG_EVENTS = [
  { key: 'ban_add',          label: 'إضافة باند',                          c: 'ed4245', m: (t) => t.includes('حظر عضو') && !t.includes('إلغاء') && !t.includes('حماية') },
  { key: 'timeout',          label: 'التايم اوت ( اعطاء / أزاله )',        c: 'e67e22', m: (t) => t.includes('مهلة عضو') },
  { key: 'channel_create',   label: 'إنشاء روم جديد',                      c: '57f287', m: (t) => t.includes('إنشاء روم') },
  { key: 'thread_create',    label: 'تم إنشاء ثريد',                       c: '57f287', m: (t) => t.includes('إنشاء ثريد') },
  { key: 'role_create',      label: 'إنشاء رتبة',                          c: '57f287', m: (t) => t.includes('إنشاء رتبة') },
  { key: 'channel_delete',   label: 'حذف الروم',                           c: 'ed4245', m: (t) => t.includes('حذف روم') },
  { key: 'thread_delete',    label: 'تم حذف الثريد',                       c: 'ed4245', m: (t) => t.includes('حذف ثريد') },
  { key: 'msg_delete',       label: 'حذف رسالة',                           c: 'ed4245', m: (t) => /حذف رسالة|حذف رسائل/.test(t) },
  { key: 'role_delete',      label: 'حذف رتبة',                            c: 'ed4245', m: (t) => t.includes('حذف رتبة') },
  { key: 'msg_edit',         label: 'تعديل الرسالة',                       c: 'fee75c', m: (t) => t.includes('تعديل رسالة') },
  { key: 'kick',             label: 'طرد العضو',                           c: 'e67e22', m: (t) => t.includes('طرد عضو') },
  { key: 'voice_move',       label: 'تم نقل العضو إلى روم صوتي آخر',       c: '5865f2', m: (t) => t.includes('نقل في الصوت') },
  { key: 'voice_disconnect', label: 'تم قطع إتصال العضو من الروم الصوتي',  c: 'e67e22', m: (t) => t.includes('قطع الصوت') },
  { key: 'member_join',      label: 'دخول عضو إلى السيرفر',                c: '57f287', m: (t) => t.includes('انضمام عضو') },
  { key: 'member_leave',     label: 'خروج عضو من السيرفر',                 c: 'ed4245', m: (t) => t.includes('مغادرة عضو') },
  { key: 'nick_change',      label: 'تغيير اسم مستعار',                    c: 'fee75c', m: (t) => t.includes('تغيير لقب') },
  { key: 'mod_command',      label: 'أمر المشرف المستخدم',                 c: '5865f2', m: (t) => t.includes('أمر المشرف') },
  { key: 'role_add',         label: 'إعطاء رتبة',                          c: '57f287', m: (t) => t.includes('إعطاء رتبة') },
  { key: 'role_remove',      label: 'سحب رتبة',                            c: 'ed4245', m: (t) => t.includes('إزالة رتبة') },
  { key: 'invites',          label: 'دعوات السيرفرات',                     c: '5865f2', m: (t) => t.includes('دعوة') },
  { key: 'ban_remove',       label: 'فك الباند',                           c: '57f287', m: (t) => t.includes('إلغاء حظر عضو') },
  { key: 'channel_update',   label: 'تعديل الروم',                         c: 'fee75c', m: (t) => t.includes('تعديل روم') },
  { key: 'thread_update',    label: 'تم تحديث الثريد',                     c: 'fee75c', m: (t) => t.includes('تحديث ثريد') },
  { key: 'channel_perms',    label: 'تعديل صلاحيات الروم',                 c: 'fee75c', m: (t) => t.includes('تعديل صلاحيات') },
  // إضافات من عندنا
  { key: 'voice_join_leave', label: 'دخول وخروج الروم الصوتي',             c: '5865f2', m: (t) => t.includes('صوت') },
  { key: 'ticket_open',      label: 'فتح تذكرة',                           c: '57f287', m: (t) => t.includes('فتح تذكرة') },
  { key: 'ticket_close',     label: 'إغلاق تذكرة',                         c: 'ed4245', m: (t) => t.includes('إغلاق تذكرة') },
];
const LOG_EVENT_DEFAULT = { on: true, channel: '', color: '' };
const LOG_DEFAULTS = {
  on: true,
  cats: Object.fromEntries(LOG_CATS.map((c) => [c.key, true])),
  events: Object.fromEntries(LOG_EVENTS.map((e) => [e.key, { ...LOG_EVENT_DEFAULT }])),
};
function logEventOf(title) { const t = String(title); return LOG_EVENTS.find((e) => e.m(t)) || null; }

// يحدد قسم الحدث من عنوانه
function logCatOf(title) {
  const t = String(title);
  if (/إعطاء رتبة|إزالة رتبة|انضمام عضو|مغادرة عضو|تغيير لقب/.test(t)) return 'members';
  if (/طرد|حظر|مهلة|حماية|فلات|أمر المشرف/.test(t)) return 'mod';
  if (/رسالة|رسائل/.test(t)) return 'messages';
  if (/الصوت|صوت/.test(t)) return 'voice';
  if (/ثريد/.test(t)) return 'channels';
  if (/رتبة/.test(t)) return 'roles';
  if (/روم|الروم/.test(t)) return 'channels';
  if (/تذكرة/.test(t)) return 'tickets';
  return 'server';
}

/* ===================== إعدادات الأوامر (تفعيل / روم / رتبة لكل أمر) ===================== */

const CMD_FILE = path.join(__dirname, 'commands.json');
// أوامر الإدارة الأساسية (message, setup, setrole, channels, help) مستثناة حتى ما ينقفل الأدمن عن إعدادات البوت
const CMD_LIST = [
  { key: 'ban',          desc: 'حظر عضو' },
  { key: 'unban',        desc: 'إلغاء حظر عضو' },
  { key: 'kick',         desc: 'طرد عضو' },
  { key: 'timeout',      desc: 'إعطاء مهلة (تايم أوت) لعضو' },
  { key: 'mute',         desc: 'كتم عضو (نفس التايم أوت)' },
  { key: 'untimeout',    desc: 'إزالة المهلة عن عضو' },
  { key: 'unmute',       desc: 'فك الكتم عن عضو' },
  { key: 'clear',        desc: 'حذف رسائل من الروم', limit: 'amount' },
  { key: 'slowmode',     desc: 'تحديد الوضع البطيء للروم', limit: 'seconds' },
  { key: 'lock',         desc: 'قفل الروم (منع الكتابة)' },
  { key: 'unlock',       desc: 'فتح الروم' },
  { key: 'level',        desc: 'فحص ليفل عضو' },
  { key: 'top',          desc: 'أعلى الأعضاء ليفل' },
  { key: 'leveltest',    desc: 'اختبار رسالة تهنئة الليفل' },
  { key: 'addlevel',     desc: 'زيادة ليفل لعضو' },
  { key: 'removelevel',  desc: 'تنقيص ليفل من عضو' },
  { key: 'tiktok',       desc: 'إشعارات تيك توك' },
  { key: 'kicklive',     desc: 'إشعارات كيك' },
  { key: 'welcomeimage', desc: 'تغيير صورة الترحيب' },
  { key: 'boostimage',   desc: 'تغيير صورة رسالة البوست' },
  { key: 'socialimage',  desc: 'تغيير صورة إشعار التيك توك أو الكيك لهذا السيرفر' },
  { key: 'account',      desc: 'تغيير حساب التيك توك أو الكيك' },
  { key: 'hide',         desc: 'إخفاء روم' },
  { key: 'unhide',       desc: 'إظهار روم' },
  { key: 'move',         desc: 'نقل عضو لروم صوتي' },
  { key: 'setnick',      desc: 'تغيير اسم عضو' },
  { key: 'rank',         desc: 'كرت الرانك والليفل' },
  { key: 'setxp',        desc: 'تحديد XP عضو' },
];
let cmdSaved = {};
try { cmdSaved = JSON.parse(fs.readFileSync(CMD_FILE, 'utf8')); } catch { cmdSaved = {}; }
const CMD_DEF = { on: true, roles: [], noRoles: [], channels: [], noChannels: [], bypass: [], limit: 0, autoDel: false };
function getCmdCfg(guild) {
  const o = cmdSaved[guild.id] || {};
  return Object.fromEntries(CMD_LIST.map((c) => {
    const st = o[c.key] || {};
    const v = { ...CMD_DEF, ...st };
    for (const f of ['roles', 'noRoles', 'channels', 'noChannels', 'bypass']) v[f] = [...(st[f] || [])];
    // ترحيل الشكل القديم (روم / رتبة واحدة)
    if (st.channel && !v.channels.includes(st.channel)) v.channels.push(st.channel);
    if (st.role && !v.roles.includes(st.role)) v.roles.push(st.role);
    delete v.channel; delete v.role;
    return [c.key, v];
  }));
}
function saveCmdCfg(guildId, patch) {
  const ids = (a) => [...new Set((Array.isArray(a) ? a : []).map(String).filter((x) => /^\d{15,25}$/.test(x)))].slice(0, 25);
  for (const c of CMD_LIST) {
    const p = patch?.[c.key];
    if (!p || typeof p !== 'object') continue;
    const o = ((cmdSaved[guildId] ||= {})[c.key] = { ...getCmdCfg({ id: guildId })[c.key] });
    if ('on' in p) o.on = p.on === true;
    for (const f of ['roles', 'noRoles', 'channels', 'noChannels', 'bypass']) if (f in p) o[f] = ids(p[f]);
    if ('limit' in p) o.limit = c.limit ? Math.max(0, Math.min(100000, parseInt(p.limit, 10) || 0)) : 0;
    if ('autoDel' in p) o.autoDel = p.autoDel === true;
  }
  try {
    fs.writeFileSync(CMD_FILE + '.tmp', JSON.stringify(cmdSaved, null, 2));
    fs.renameSync(CMD_FILE + '.tmp', CMD_FILE);
  } catch (err) { console.error('commands save error:', err.message); }
}

let savedLog = {};
try { savedLog = JSON.parse(fs.readFileSync(LOG_FILE, 'utf8')); } catch { savedLog = {}; }
let logHist = {};
try { logHist = JSON.parse(fs.readFileSync(LOG_HIST_FILE, 'utf8')); } catch { logHist = {}; }

function getLogCfg(guild) {
  const o = savedLog[guild.id] || {};
  const events = {};
  for (const e of LOG_EVENTS) events[e.key] = { ...LOG_EVENT_DEFAULT, ...((o.events || {})[e.key] || {}) };
  return { on: o.on !== false, cats: { ...LOG_DEFAULTS.cats, ...(o.cats || {}) }, events };
}
function saveLogCfg(guildId, patch) {
  const cur = savedLog[guildId] || { on: true, cats: {} };
  if ('on' in patch) cur.on = patch.on === true;
  if (patch.cats && typeof patch.cats === 'object') {
    for (const c of LOG_CATS) if (c.key in patch.cats) (cur.cats ||= {})[c.key] = patch.cats[c.key] === true;
  }
  if (patch.events && typeof patch.events === 'object') {
    cur.events ||= {};
    for (const e of LOG_EVENTS) {
      const p = patch.events[e.key];
      if (!p || typeof p !== 'object') continue;
      const o = (cur.events[e.key] ||= { ...LOG_EVENT_DEFAULT });
      if ('on' in p) o.on = p.on === true;
      if ('channel' in p) o.channel = /^\d{15,25}$/.test(String(p.channel)) ? String(p.channel) : '';
      if ('color' in p) {
        const hex = String(p.color || '').replace('#', '').toLowerCase();
        o.color = /^[0-9a-f]{6}$/.test(hex) && hex !== e.c ? hex : '';
      }
    }
  }
  savedLog[guildId] = cur;
  try {
    fs.writeFileSync(LOG_FILE + '.tmp', JSON.stringify(savedLog, null, 2));
    fs.renameSync(LOG_FILE + '.tmp', LOG_FILE);
  } catch (err) { console.error('logs save error:', err.message); }
}

let histTimer = null;
function saveLogHist() {
  if (histTimer) return;
  histTimer = setTimeout(() => {
    histTimer = null;
    try {
      fs.writeFileSync(LOG_HIST_FILE + '.tmp', JSON.stringify(logHist));
      fs.renameSync(LOG_HIST_FILE + '.tmp', LOG_HIST_FILE);
    } catch (err) { console.error('logs history save error:', err.message); }
  }, 5000);
  histTimer.unref?.();
}

// يحوّل المنشنات إلى أسماء حتى تنقرأ بالوحة
function plainText(guild, s) {
  return String(s ?? '')
    .replace(/<@!?(\d+)>/g, (m, id) => '@' + (guild.members.cache.get(id)?.displayName || id))
    .replace(/<@&(\d+)>/g, (m, id) => '@' + (guild.roles.cache.get(id)?.name || id))
    .replace(/<#(\d+)>/g, (m, id) => '#' + (guild.channels.cache.get(id)?.name || id))
    .replace(/<a?:(\w+):\d+>/g, ':$1:');
}

function recordLog(guild, cat, title, color, description, fields) {
  const arr = (logHist[guild.id] ||= []);
  arr.push({
    t: Date.now(), cat, title: String(title), color: '#' + Number(color).toString(16).padStart(6, '0'),
    desc: plainText(guild, description).slice(0, 400),
    fields: fields.map((f) => ({ name: String(f.name), value: plainText(guild, f.value || '—').slice(0, 200) })),
  });
  if (arr.length > LOG_HIST_MAX) arr.splice(0, arr.length - LOG_HIST_MAX);
  saveLogHist();
}

function getLogHistory(guildId, cat = '', limit = 100) {
  const arr = logHist[guildId] || [];
  return arr.filter((x) => !cat || x.cat === cat).slice(-limit).reverse();
}
function clearLogHistory(guildId) { logHist[guildId] = []; saveLogHist(); }

async function sendLog(guild, title, color, description, fields = [], user = null) {
  try {
    const cat = logCatOf(title);
    const L = getLogCfg(guild);
    if (!L.on) return;
    const ev = logEventOf(title);
    const E = ev ? L.events[ev.key] : null;
    if (E && E.on === false) return;
    if (E && E.color) color = parseInt(E.color, 16);
    recordLog(guild, cat, title, color, description, fields);
    const ch = E ? guild.channels.cache.get(E.channel) : guild.channels.cache.get(gset(guild, 'log'));
    if (!ch) return;
    const e = new EmbedBuilder().setTitle(title).setColor(color).setTimestamp();
    if (description) e.setDescription(description.slice(0, 4000));
    if (fields.length) e.addFields(fields.map((f) => ({ ...f, value: String(f.value || '—').slice(0, 1024) })));
    if (user) e.setThumbnail(user.displayAvatarURL());
    await ch.send({ embeds: [e] });
  } catch (err) {
    console.error('log error:', err.message);
  }
}

// يجيب اللي نفّذ العملية من سجل التدقيق
async function executor(guild, type, targetId = null) {
  try {
    await sleep(1200);
    const logs = await guild.fetchAuditLogs({ type, limit: 6 });
    const entry = logs.entries.find(
      (x) => Date.now() - x.createdTimestamp < 10000 && (!targetId || x.targetId === targetId)
    );
    return entry ? { user: entry.executor, reason: entry.reason, entry } : null;
  } catch {
    return null;
  }
}

const by = (x) => (x?.user ? `<@${x.user.id}>` : 'غير معروف');

/* ===================== رسائل قابلة للتعديل من ديسكورد (/message) ===================== */

const MSG_FILE = path.join(__dirname, 'messages.json');
const MSG_DEFAULTS = {
  welcome:      { label: 'رسالة الترحيب',     text: 'أهلاً وسهلاً نورت السيرفر',                       color: 'e8590c', vars: '{user} {server}' },
  tiktok_live:  { label: 'تيك توك - لايف',    text: '{name} لايف 🔴 تفاعلكم في اللايف',               color: 'ff2d55', vars: '{name}' },
  tiktok_video: { label: 'تيك توك - فيديو',   text: '{name} نزّل فيديو جديد 🎬 تفاعلكم على الفيديو',  color: 'ff2d55', vars: '{name}' },
  kick_live:    { label: 'كيك - لايف',        text: '{name} لايف 🔴 تفاعلكم في اللايف',               color: '53fc18', vars: '{name} {title} {category}' },
  boost_title:  { label: 'رسالة البوست - العنوان', text: 'بوست جديد', color: '4b00ff', vars: '{user} {server} {count}' },
  boost:        { label: 'رسالة البوست - الوصف', text: '✨ كفو ع البوست يا أسطورة\n✨ انت حالياً رقم البوست ({count})', color: '4b00ff', vars: '{user} {server} {count}' },
  levelup:      { label: 'رسالة الليفل',      text: '### - 🥳**مبروووك** {user}<a:hso:1479909689063116890>\n### - **وصـلـت ألى لـفـل** {level}.<a:hso1:1479947449731645658>', color: '5865f2', vars: '{user} {level}' },
};
// رسائل كل سيرفر: { guildId: { welcome: {text,color}, ... } } و _default للشكل القديم (سيرفر واحد)
let msgSaved = {};
try { msgSaved = JSON.parse(fs.readFileSync(MSG_FILE, 'utf8')); } catch { msgSaved = {}; }
if (Object.keys(msgSaved).some((k) => MSG_DEFAULTS[k])) {
  const old = {};
  for (const k of Object.keys(msgSaved)) if (MSG_DEFAULTS[k]) { old[k] = msgSaved[k]; delete msgSaved[k]; }
  msgSaved._default = { ...(msgSaved._default || {}), ...old };
}
function saveMsgs() {
  try {
    fs.writeFileSync(MSG_FILE + '.tmp', JSON.stringify(msgSaved, null, 2));
    fs.renameSync(MSG_FILE + '.tmp', MSG_FILE);
  } catch (err) { console.error('messages save error:', err.message); }
}
// صورة الترحيب لكل سيرفر: welcome-<guildId>.<ext> ، وإذا ما موجودة ياخذ القديمة welcome.<ext>
const IMG_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
// صور كل سيرفر (ترحيب / تيك توك / كيك): <kind>-<guildId>.<ext> ، وإذا ما موجودة ياخذ القديمة <kind>.<ext>
// وإذا موجود أكثر من ملف بصيغ مختلفة ناخذ الأحدث
function findImage(kind, bases) {
  for (const base of bases) {
    let best = null;
    for (const e of IMG_EXTS) {
      const file = path.join(__dirname, `${base}.${e}`);
      try {
        const t = fs.statSync(file).mtimeMs;
        if (!best || t > best.t) best = { t, file, ext: e };
      } catch {}
    }
    if (best) return { file: best.file, name: `${kind}.${best.ext}` };
  }
  return null;
}
// اسم ملف الصورة (بدون الصيغة): عامة للسيرفر <kind>-<guildId> ، أو خاصة بيوزر <kind>-<guildId>-u-<user>
const imgBase = (kind, guildId, user) => (user ? `${kind}-${guildId}-u-${String(user).toLowerCase()}` : `${kind}-${guildId}`);
function guildImageOf(kind, guild) {
  const own = findImage(kind, [imgBase(kind, guild.id)]);
  if (own) return own;
  // إذا انمسحت الصورة من اللوحة/الأمر نحط علامة .none حتى ما يرجع ياخذ الصورة القديمة المشتركة
  if (fs.existsSync(path.join(__dirname, `${kind}-${guild.id}.none`))) return null;
  return findImage(kind, [kind]);
}
// صورة خاصة بيوزر معين (تيك توك / كيك)
function userImageOf(kind, guild, user) {
  return user ? findImage(kind, [imgBase(kind, guild.id, user)]) : null;
}
function removeImageFiles(kind, guildId, user) {
  for (const e of IMG_EXTS) { try { fs.unlinkSync(path.join(__dirname, `${imgBase(kind, guildId, user)}.${e}`)); } catch {} }
}
function removeGuildImage(kind, guildId) {
  removeImageFiles(kind, guildId);
  try { fs.writeFileSync(path.join(__dirname, `${kind}-${guildId}.none`), '1'); } catch {}
}
function clearImageTombstone(kind, guildId) {
  try { fs.unlinkSync(path.join(__dirname, `${kind}-${guildId}.none`)); } catch {}
}
const welcomeImageOf = (guild) => guildImageOf('welcome', guild);

// أقدم سيرفر دخله البوت (= السيرفر الأصلي من أيام النسخة ذات السيرفر الواحد)
function oldestGuild() {
  return [...client.guilds.cache.values()].sort((a, b) => (a.joinedTimestamp || Number.MAX_SAFE_INTEGER) - (b.joinedTimestamp || Number.MAX_SAFE_INTEGER))[0] || null;
}
// السيرفر الجديد ياخذ الرسائل الافتراضية فقط (بدون رسائل سيرفر ثاني)
// ترتيب الرسالة: الافتراضية ← رسالة السيرفر ← رسالة خاصة بيوزر (تيك توك / كيك) إذا انحطت
const getMsg = (key, guild, user) => ({
  ...MSG_DEFAULTS[key],
  ...(guild ? msgSaved[guild.id]?.[key] || {} : {}),
  ...(guild && user ? msgSaved[guild.id]?.[`${key}@${String(user).toLowerCase()}`] || {} : {}),
});
// مرة وحدة: الرسائل القديمة المشتركة (_default) تنتقل للسيرفر الأصلي بس وتنمسح من الباقي
client.once(Events.ClientReady, () => {
  if (!msgSaved._default) return;
  const g = oldestGuild();
  if (!g) return;
  const own = (msgSaved[g.id] ||= {});
  for (const [k, v] of Object.entries(msgSaved._default)) if (!own[k]) own[k] = v;
  delete msgSaved._default;
  saveMsgs();
});
// علامة اتجاه RTL تنحط بعد رموز ماركداون (# عنوان كبير، > اقتباس) حتى ما تكسرها
const rtlText = (t) => String(t).split('\n').map((l) => l.replace(/^((?:#{1,3} |-# |> )*)/, '$1\u200F')).join('\n');
const fillMsg = (t, vars = {}) => String(t).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? vars[k] : m));
const msgColor = (hex) => parseInt(String(hex).replace('#', ''), 16);

/* ===================== جاهز ===================== */

client.once(Events.ClientReady, (c) => console.log(`✅ شغال باسم ${c.user.tag}`));

/* ===================== انضمام: رتبة تلقائية + ترحيب + لوق ===================== */

client.on(Events.GuildMemberAdd, async (member) => {
  // رتبة تلقائية (عضو / بوت)
  try {
    const roleId = gset(member.guild, member.user.bot ? 'bot' : 'member');
    if (roleId) await member.roles.add(roleId);
  } catch (e) {
    console.error('auto role:', e.message);
  }

  // رسالة الترحيب (امبد) بتصميم السيرفر
  try {
    const ch = member.guild.channels.cache.get(gset(member.guild, 'welcome'));
    if (ch) {
      // يبحث عن صورة الترحيب بأي صيغة: welcome.png / jpg / jpeg / webp / gif
      const wimg = welcomeImageOf(member.guild);
      const bannerName = wimg ? wimg.name : null;
      const bannerPath = wimg ? wimg.file : null;
      let cardBuf = null;
      try { cardBuf = await xWelcomeCard(member, wimg); } catch (e) { console.error('welcome card:', e.message); }
      const hasBanner = !!wimg || !!cardBuf;
      const rulesCh = gset(member.guild, 'rules');
      const chatCh = gset(member.guild, 'chat');

      const embed = new EmbedBuilder()
        .setColor(msgColor(getMsg('welcome', member.guild).color))
        .setDescription([
          `**${fillMsg(getMsg('welcome', member.guild).text, { user: `${member}`, server: member.guild.name, member: `${member}`, name: member.displayName })}**`,
          ...(rulesCh ? ['', `**القوانين** : <#${rulesCh}>`] : []),
          ...(chatCh ? ['', `**الدردشه** : <#${chatCh}>`] : []),
        ].join('\n'));
      if (cardBuf) embed.setImage('attachment://welcome-card.png');
      else if (hasBanner) embed.setImage(`attachment://${bannerName}`);

      const row = chatCh
        ? new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setLabel('خلصت قراءة؟ توجه للدردشة')
              .setStyle(ButtonStyle.Link)
              .setURL(`https://discord.com/channels/${member.guild.id}/${chatCh}`)
          )
        : null;

      await ch.send({
        content: `${member}`,
        embeds: [embed],
        components: row ? [row] : [],
        files: cardBuf ? [new AttachmentBuilder(cardBuf, { name: 'welcome-card.png' })] : (hasBanner ? [new AttachmentBuilder(bannerPath, { name: bannerName })] : []),
      });
    }
  } catch (e) {
    console.error('welcome:', e.message);
  }

  sendLog(member.guild, '📥 انضمام عضو', C.green, `${member} (${member.user.tag})`, [
    { name: 'النوع', value: member.user.bot ? 'بوت' : 'عضو', inline: true },
    { name: 'تاريخ إنشاء الحساب', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`, inline: true },
  ], member.user);
});

/* ===================== مغادرة / طرد ===================== */

client.on(Events.GuildMemberRemove, async (member) => {
  const kick = await executor(member.guild, AuditLogEvent.MemberKick, member.id);
  if (kick) {
    return sendLog(member.guild, '👢 طرد عضو', C.orange, `<@${member.id}>`, [
      { name: 'بواسطة', value: by(kick), inline: true },
      { name: 'السبب', value: kick.reason || 'بدون سبب', inline: true },
    ], member.user);
  }
  const ban = await executor(member.guild, AuditLogEvent.MemberBanAdd, member.id);
  if (ban) return; // يسجل في حدث الحظر
  sendLog(member.guild, '📤 مغادرة عضو', C.red, `<@${member.id}> (${member.user?.tag || member.id})`, [], member.user);
});

/* ===================== حظر / فك حظر ===================== */

client.on(Events.GuildBanAdd, async (ban) => {
  const ex = await executor(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
  sendLog(ban.guild, '🔨 حظر عضو', C.red, `<@${ban.user.id}> (${ban.user.tag})`, [
    { name: 'بواسطة', value: by(ex), inline: true },
    { name: 'السبب', value: ban.reason || ex?.reason || 'بدون سبب', inline: true },
  ], ban.user);
});

client.on(Events.GuildBanRemove, async (ban) => {
  const ex = await executor(ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id);
  sendLog(ban.guild, '✅ إلغاء حظر عضو', C.green, `<@${ban.user.id}> (${ban.user.tag})`, [
    { name: 'بواسطة', value: by(ex), inline: true },
  ], ban.user);
});

/* ===================== رسالة البوست (Boost) ===================== */

// ترسل رسالة شكر البوست. تُستخدم من الحدث الحقيقي ومن زر "تجربة" بالداشبورد
async function sendBoostMessage(guild, member) {
  const ch = guild.channels.cache.get(gset(guild, 'boost'));
  if (!ch) return { ok: false, error: 'حدد روم البوست أول وانحفظ.' };
  try {
    const vars = { user: `${member}`, server: guild.name, count: guild.premiumSubscriptionCount ?? 0, name: member.displayName };
    const title = fillMsg(getMsg('boost_title', guild).text, vars);
    const embed = new EmbedBuilder()
      .setColor(msgColor(getMsg('boost', guild).color))
      .setTitle(title.slice(0, 256))
      .setDescription(fillMsg(getMsg('boost', guild).text, vars).slice(0, 4000))
      .setAuthor({ name: member.displayName, iconURL: member.displayAvatarURL() })
      .setFooter({ text: member.displayName })
      .setTimestamp();
    const img = guildImageOf('boost', guild);
    if (img) embed.setImage(`attachment://${img.name}`);
    await ch.send({
      content: `${member}`,
      embeds: [embed],
      files: img ? [new AttachmentBuilder(img.file, { name: img.name })] : [],
      allowedMentions: { users: [member.id] },
    });
    return { ok: true, channel: ch };
  } catch (e) {
    console.error('boost:', e.message);
    return { ok: false, error: `فشل الإرسال (${e.message}). تأكد من صلاحيات البوت بالروم: إرسال رسائل + تضمين روابط + إرفاق ملفات.` };
  }
}

client.on(Events.GuildMemberUpdate, async (oldM, newM) => {
  // أول مرة يسوي العضو بوست (premiumSince من فاضي إلى تاريخ). لازم نعرف الحالة القديمة
  if (oldM.partial || oldM.premiumSince || !newM.premiumSince) return;
  await sendBoostMessage(newM.guild, newM);
});

/* ===================== تحديث عضو: لقب / رتب / مهلة ===================== */

client.on(Events.GuildMemberUpdate, async (oldM, newM) => {
  const g = newM.guild;

  if (oldM.nickname !== newM.nickname) {
    const ex = await executor(g, AuditLogEvent.MemberUpdate, newM.id);
    sendLog(g, '✏️ تغيير لقب', C.yellow, `${newM}`, [
      { name: 'قبل', value: oldM.nickname || 'بدون', inline: true },
      { name: 'بعد', value: newM.nickname || 'بدون', inline: true },
      { name: 'بواسطة', value: by(ex), inline: true },
    ], newM.user);
  }

  if (!oldM.partial) {
    const added = newM.roles.cache.filter((r) => !oldM.roles.cache.has(r.id));
    const removed = oldM.roles.cache.filter((r) => !newM.roles.cache.has(r.id));
    if (added.size || removed.size) {
      const ex = await executor(g, AuditLogEvent.MemberRoleUpdate, newM.id);
      if (added.size)
        sendLog(g, '➕ إعطاء رتبة', C.green, `${newM}`, [
          { name: 'الرتب', value: added.map((r) => `${r}`).join(' '), inline: true },
          { name: 'بواسطة', value: by(ex), inline: true },
        ], newM.user);
      if (removed.size)
        sendLog(g, '➖ إزالة رتبة', C.red, `${newM}`, [
          { name: 'الرتب', value: removed.map((r) => `${r}`).join(' '), inline: true },
          { name: 'بواسطة', value: by(ex), inline: true },
        ], newM.user);
    }
  }

  const oT = oldM.communicationDisabledUntilTimestamp;
  const nT = newM.communicationDisabledUntilTimestamp;
  if (oT !== nT) {
    const ex = await executor(g, AuditLogEvent.MemberUpdate, newM.id);
    if (nT && nT > Date.now())
      sendLog(g, '⏳ مهلة عضو (تايم أوت)', C.orange, `${newM}`, [
        { name: 'تنتهي', value: `<t:${Math.floor(nT / 1000)}:R>`, inline: true },
        { name: 'بواسطة', value: by(ex), inline: true },
        { name: 'السبب', value: ex?.reason || 'بدون سبب', inline: true },
      ], newM.user);
    else
      sendLog(g, '⏳ إزالة مهلة عضو', C.green, `${newM}`, [{ name: 'بواسطة', value: by(ex), inline: true }], newM.user);
  }
});

/* ===================== الرسائل ===================== */

client.on(Events.MessageDelete, async (m) => {
  if (!m.guild || m.author?.id === client.user.id) return;
  const ex = m.author ? await executor(m.guild, AuditLogEvent.MessageDelete, m.author.id) : null;
  sendLog(m.guild, '🗑️ حذف رسالة', C.red, m.content || '*(غير متوفر / مرفق)*', [
    { name: 'الكاتب', value: m.author ? `<@${m.author.id}>` : 'غير معروف', inline: true },
    { name: 'الروم', value: `<#${m.channelId}>`, inline: true },
    { name: 'حُذفت بواسطة', value: ex ? by(ex) : 'الكاتب أو غير معروف', inline: true },
  ], m.author);
});

client.on(Events.MessageBulkDelete, async (messages, channel) => {
  const ex = await executor(channel.guild, AuditLogEvent.MessageBulkDelete);
  sendLog(channel.guild, '🗑️ حذف رسائل (جماعي)', C.red, null, [
    { name: 'العدد', value: messages.size, inline: true },
    { name: 'الروم', value: `${channel}`, inline: true },
    { name: 'بواسطة', value: by(ex), inline: true },
  ]);
});

client.on(Events.MessageUpdate, (o, n) => {
  if (!n.guild || n.author?.bot || o.content === n.content) return;
  sendLog(n.guild, '📝 تعديل رسالة', C.yellow, `[الانتقال للرسالة](${n.url})`, [
    { name: 'قبل', value: o.content || '—' },
    { name: 'بعد', value: n.content || '—' },
    { name: 'الكاتب', value: `${n.author}`, inline: true },
    { name: 'الروم', value: `${n.channel}`, inline: true },
  ], n.author);
});

/* ===================== رومات صوت مؤقتة ===================== */

const TV = { file: path.join(__dirname, 'tempvoice.json'), cooldown: 5000 };
let tvData; // { channelId: ownerId }
try { tvData = JSON.parse(fs.readFileSync(TV.file, 'utf8')); } catch { tvData = {}; }
const saveTV = () => { try { fs.writeFileSync(TV.file, JSON.stringify(tvData)); } catch {} };

const tvSilent = new Set(); // رومات مؤقتة ما نسجل إنشاءها/حذفها بقناة اللوق
const tvBusy = new Set();   // أعضاء قيد إنشاء روم الحين (يمنع التكرار)
const tvLast = new Map();   // آخر وقت إنشاء لكل عضو (كولداون)

async function deleteTempVoice(ch) {
  tvSilent.add(ch.id);
  delete tvData[ch.id];
  saveTV();
  await ch.delete('روم مؤقت فاضي').catch((e) => console.error(`tempvoice delete (${ch.name}):`, e.message));
  setTimeout(() => tvSilent.delete(ch.id), 30000);
}

async function createTempVoice(member, trigger) {
  const guild = member.guild;

  // إذا عنده روم مؤقت موجود، نرجّعه له بدل ما نسوي ثاني
  const ownedId = Object.keys(tvData).find((id) => tvData[id] === member.id && guild.channels.cache.has(id));
  if (ownedId) return member.voice.setChannel(ownedId).catch(() => {});

  // كولداون ضد السبام
  if (Date.now() - (tvLast.get(member.id) || 0) < TV.cooldown)
    return member.voice.disconnect('كولداون الرومات المؤقتة').catch(() => {});
  tvLast.set(member.id, Date.now());

  const ch = await guild.channels.create({
    name: `🎧 ${member.displayName}`.slice(0, 100),
    type: ChannelType.GuildVoice,
    parent: trigger.parentId ?? undefined, // نفس كاتيجوري روم "أنشئ روم" وتورث صلاحياتها
    bitrate: Math.min(trigger.bitrate, guild.maximumBitrate),
    userLimit: trigger.userLimit,
    reason: `روم مؤقت لـ ${member.user.tag}`,
  });
  tvSilent.add(ch.id);
  tvData[ch.id] = member.id;
  saveTV();

  // صاحب الروم يكدر يغيّر اسمه وعدد الأعضاء وينقل الناس
  await ch.permissionOverwrites
    .edit(member.id, { ViewChannel: true, Connect: true, ManageChannels: true, MoveMembers: true })
    .catch((e) => console.error('tempvoice perms:', e.message));

  // العضو طلع قبل ما ننقله؟ نحذف الروم
  if (member.voice.channelId !== trigger.id) return deleteTempVoice(ch);
  await member.voice.setChannel(ch).catch(() => deleteTempVoice(ch));
}

async function checkTempEmpty(guild, id) {
  const ch = guild.channels.cache.get(id);
  if (!ch) { delete tvData[id]; saveTV(); return; }
  console.log(`[tempvoice] فحص ${ch.name}: الأعضاء بالداخل = ${ch.members.size}`);
  if (ch.members.size === 0) await deleteTempVoice(ch);
}

// فحص دوري: يحذف أي روم مؤقت فاضي (يعوّض أي حدث فات)
async function sweepTemp() {
  for (const id of Object.keys(tvData)) {
    const ch = client.channels.cache.get(id);
    if (!ch) { delete tvData[id]; saveTV(); continue; }
    if (Date.now() - ch.createdTimestamp < 15000) continue; // الروم جديد، العضو لسه ينتقل له
    if (ch.members?.size === 0) await deleteTempVoice(ch);
  }
}

client.on(Events.VoiceStateUpdate, async (o, n) => {
  if (!n.guild) return;
  const tvId = gset(n.guild, 'tempvoice');
  if (!tvId) return;
  try {
    // دخل روم "أنشئ روم"
    if (n.channelId === tvId && n.member && !n.member.user.bot && !tvBusy.has(n.member.id) && premium.isPremium(n.guild.id)) {
      tvBusy.add(n.member.id);
      try { await createTempVoice(n.member, n.channel); } finally { tvBusy.delete(n.member.id); }
    }
    // طلع من روم مؤقت: إذا فرغ نحذفه
    if (o.channelId && o.channelId !== n.channelId && tvData[o.channelId]) {
      await checkTempEmpty(o.guild, o.channelId);
      setTimeout(() => checkTempEmpty(o.guild, o.channelId).catch(() => {}), 3000); // إعادة فحص احتياط
    }
  } catch (e) {
    console.error('tempvoice:', e.message);
  }
});

// إذا انحذف روم مؤقت يدوياً ننظف السجل
client.on(Events.ChannelDelete, (ch) => {
  if (tvData[ch.id]) { delete tvData[ch.id]; saveTV(); }
});

// بعد إعادة تشغيل البوت: نحذف الرومات المؤقتة اللي فرغت وقت ما كان طافي
client.once(Events.ClientReady, async () => {
  await sweepTemp();
  setInterval(() => sweepTemp().catch((e) => console.error('tempvoice sweep:', e.message)), 60000);
});

/* ===================== الرومات ===================== */

client.on(Events.ChannelCreate, async (ch) => {
  if (!ch.guild) return;
  const ex = await executor(ch.guild, AuditLogEvent.ChannelCreate, ch.id);
  if (tvSilent.has(ch.id)) return;
  sendLog(ch.guild, '📁 إنشاء روم', C.green, `${ch} (${ch.name})`, [
    { name: 'النوع', value: ChannelType[ch.type], inline: true },
    { name: 'بواسطة', value: by(ex), inline: true },
  ]);
});

client.on(Events.ChannelDelete, async (ch) => {
  if (!ch.guild) return;
  if (tvSilent.has(ch.id)) return;
  const ex = await executor(ch.guild, AuditLogEvent.ChannelDelete, ch.id);
  sendLog(ch.guild, '🗑️ حذف روم', C.red, `#${ch.name}`, [
    { name: 'النوع', value: ChannelType[ch.type], inline: true },
    { name: 'بواسطة', value: by(ex), inline: true },
  ]);
});

client.on(Events.ChannelUpdate, async (o, n) => {
  if (!n.guild) return;
  const changes = [];
  if (o.name !== n.name) changes.push({ name: 'الاسم', value: `${o.name} ➜ ${n.name}` });
  if (o.topic !== n.topic) changes.push({ name: 'الوصف', value: `${o.topic || '—'} ➜ ${n.topic || '—'}` });
  if (o.nsfw !== n.nsfw) changes.push({ name: 'NSFW', value: `${o.nsfw} ➜ ${n.nsfw}` });
  if (o.rateLimitPerUser !== n.rateLimitPerUser)
    changes.push({ name: 'الوضع البطيء', value: `${o.rateLimitPerUser}s ➜ ${n.rateLimitPerUser}s` });
  if (o.parentId !== n.parentId) changes.push({ name: 'الكاتيجوري', value: `${o.parent?.name || '—'} ➜ ${n.parent?.name || '—'}` });

  if (changes.length) {
    const ex = await executor(n.guild, AuditLogEvent.ChannelUpdate, n.id);
    sendLog(n.guild, '🛠️ تعديل روم', C.yellow, `${n}`, [...changes, { name: 'بواسطة', value: by(ex) }]);
  }

  // صلاحيات الروم
  if (o.permissionOverwrites && n.permissionOverwrites) {
    const diff = [];
    const oc = o.permissionOverwrites.cache, nc = n.permissionOverwrites.cache;
    nc.forEach((ow, id) => {
      const old = oc.get(id);
      if (!old || old.allow.bitfield !== ow.allow.bitfield || old.deny.bitfield !== ow.deny.bitfield) {
        const who = ow.type === 0 ? `<@&${id}>` : `<@${id}>`;
        const allowed = ow.allow.toArray().join(', ') || '—';
        const denied = ow.deny.toArray().join(', ') || '—';
        diff.push(`${who}\n✅ ${allowed}\n❌ ${denied}`);
      }
    });
    oc.forEach((ow, id) => {
      if (!nc.has(id)) diff.push(`${ow.type === 0 ? `<@&${id}>` : `<@${id}>`} — تمت إزالة الصلاحيات`);
    });
    if (diff.length) {
      const ex = await executor(n.guild, AuditLogEvent.ChannelOverwriteUpdate, n.id);
      sendLog(n.guild, '🔐 تعديل صلاحيات الروم', C.yellow, `${n}\n\n${diff.join('\n\n')}`, [
        { name: 'بواسطة', value: by(ex) },
      ]);
    }
  }
});

/* ===================== الرتب ===================== */

client.on(Events.GuildRoleCreate, async (r) => {
  const ex = await executor(r.guild, AuditLogEvent.RoleCreate, r.id);
  sendLog(r.guild, '🎭 إنشاء رتبة', C.green, `${r} (${r.name})`, [{ name: 'بواسطة', value: by(ex) }]);
});

client.on(Events.GuildRoleDelete, async (r) => {
  const ex = await executor(r.guild, AuditLogEvent.RoleDelete, r.id);
  sendLog(r.guild, '🎭 حذف رتبة', C.red, `${r.name}`, [{ name: 'بواسطة', value: by(ex) }]);
});

client.on(Events.GuildRoleUpdate, async (o, n) => {
  const ch = [];
  if (o.name !== n.name) ch.push({ name: 'الاسم', value: `${o.name} ➜ ${n.name}` });
  if (o.color !== n.color) ch.push({ name: 'اللون', value: `#${o.color.toString(16)} ➜ #${n.color.toString(16)}` });
  if (o.hoist !== n.hoist) ch.push({ name: 'عرض منفصل', value: `${o.hoist} ➜ ${n.hoist}` });
  if (o.mentionable !== n.mentionable) ch.push({ name: 'قابلة للمنشن', value: `${o.mentionable} ➜ ${n.mentionable}` });
  if (o.permissions.bitfield !== n.permissions.bitfield) {
    const a = n.permissions.missing(o.permissions).join(', ') || '—';
    const r = o.permissions.missing(n.permissions).join(', ') || '—';
    ch.push({ name: 'صلاحيات أُضيفت', value: a }, { name: 'صلاحيات أُزيلت', value: r });
  }
  if (!ch.length) return;
  const ex = await executor(n.guild, AuditLogEvent.RoleUpdate, n.id);
  sendLog(n.guild, '🎭 تعديل رتبة', C.yellow, `${n}`, [...ch, { name: 'بواسطة', value: by(ex) }]);
});

/* ===================== السيرفر ===================== */

client.on(Events.GuildUpdate, async (o, n) => {
  const ch = [];
  if (o.name !== n.name) ch.push({ name: 'الاسم', value: `${o.name} ➜ ${n.name}` });
  if (o.icon !== n.icon) ch.push({ name: 'الأيقونة', value: 'تم تغييرها' });
  if (o.banner !== n.banner) ch.push({ name: 'البانر', value: 'تم تغييره' });
  if (o.verificationLevel !== n.verificationLevel) ch.push({ name: 'مستوى التحقق', value: `${o.verificationLevel} ➜ ${n.verificationLevel}` });
  if (o.ownerId !== n.ownerId) ch.push({ name: 'المالك', value: `<@${o.ownerId}> ➜ <@${n.ownerId}>` });
  if (o.afkChannelId !== n.afkChannelId) ch.push({ name: 'روم AFK', value: 'تم تغييره' });
  if (o.vanityURLCode !== n.vanityURLCode) ch.push({ name: 'الرابط المخصص', value: `${o.vanityURLCode || '—'} ➜ ${n.vanityURLCode || '—'}` });
  if (!ch.length) return;
  const ex = await executor(n, AuditLogEvent.GuildUpdate);
  sendLog(n, '⚙️ تعديل السيرفر', C.yellow, null, [...ch, { name: 'بواسطة', value: by(ex) }]);
});

/* ===================== الإيموجيات والملصقات ===================== */

client.on(Events.GuildEmojiCreate, async (e) => {
  const ex = await executor(e.guild, AuditLogEvent.EmojiCreate, e.id);
  sendLog(e.guild, '😀 إضافة إيموجي', C.green, `${e} \`${e.name}\``, [{ name: 'بواسطة', value: by(ex) }]);
});
client.on(Events.GuildEmojiDelete, async (e) => {
  const ex = await executor(e.guild, AuditLogEvent.EmojiDelete, e.id);
  sendLog(e.guild, '😀 حذف إيموجي', C.red, `\`${e.name}\``, [{ name: 'بواسطة', value: by(ex) }]);
});
client.on(Events.GuildEmojiUpdate, async (o, n) => {
  if (o.name === n.name) return;
  const ex = await executor(n.guild, AuditLogEvent.EmojiUpdate, n.id);
  sendLog(n.guild, '😀 تعديل إيموجي', C.yellow, `${n}`, [
    { name: 'الاسم', value: `${o.name} ➜ ${n.name}` }, { name: 'بواسطة', value: by(ex) },
  ]);
});

client.on(Events.GuildStickerCreate, async (s) => {
  const ex = await executor(s.guild, AuditLogEvent.StickerCreate, s.id);
  sendLog(s.guild, '🏷️ إضافة ملصق', C.green, `\`${s.name}\``, [{ name: 'بواسطة', value: by(ex) }]);
});
client.on(Events.GuildStickerDelete, async (s) => {
  const ex = await executor(s.guild, AuditLogEvent.StickerDelete, s.id);
  sendLog(s.guild, '🏷️ حذف ملصق', C.red, `\`${s.name}\``, [{ name: 'بواسطة', value: by(ex) }]);
});
client.on(Events.GuildStickerUpdate, async (o, n) => {
  if (o.name === n.name && o.description === n.description) return;
  const ex = await executor(n.guild, AuditLogEvent.StickerUpdate, n.id);
  sendLog(n.guild, '🏷️ تعديل ملصق', C.yellow, null, [
    { name: 'الاسم', value: `${o.name} ➜ ${n.name}` }, { name: 'بواسطة', value: by(ex) },
  ]);
});

/* ===================== الدعوات ===================== */

client.on(Events.InviteCreate, (i) =>
  sendLog(i.guild, '🔗 إنشاء دعوة', C.green, `https://discord.gg/${i.code}`, [
    { name: 'بواسطة', value: i.inviter ? `${i.inviter}` : 'غير معروف', inline: true },
    { name: 'الروم', value: `${i.channel}`, inline: true },
    { name: 'الاستخدامات', value: i.maxUses || '∞', inline: true },
    { name: 'تنتهي', value: i.expiresTimestamp ? `<t:${Math.floor(i.expiresTimestamp / 1000)}:R>` : 'أبداً', inline: true },
  ])
);
client.on(Events.InviteDelete, (i) => sendLog(i.guild, '🔗 حذف دعوة', C.red, `\`${i.code}\``));

client.on(Events.ThreadCreate, async (t, isNew) => {
  if (!isNew || !t.guild) return;
  const ex = await executor(t.guild, AuditLogEvent.ThreadCreate, t.id);
  sendLog(t.guild, '🧵 إنشاء ثريد', C.green, `${t} (${t.name})`, [
    { name: 'الروم', value: t.parent ? `${t.parent}` : '—', inline: true },
    { name: 'بواسطة', value: ex ? by(ex) : (t.ownerId ? `<@${t.ownerId}>` : 'غير معروف'), inline: true },
  ]);
});
client.on(Events.ThreadDelete, async (t) => {
  if (!t.guild) return;
  const ex = await executor(t.guild, AuditLogEvent.ThreadDelete, t.id);
  sendLog(t.guild, '🧵 حذف ثريد', C.red, `${t.name}`, [
    { name: 'الروم', value: t.parent ? `${t.parent}` : '—', inline: true },
    { name: 'بواسطة', value: by(ex), inline: true },
  ]);
});
client.on(Events.ThreadUpdate, async (o, n) => {
  if (!n.guild) return;
  const ch = [];
  if (o.name !== n.name) ch.push({ name: 'الاسم', value: `${o.name} ➜ ${n.name}` });
  if (o.locked !== n.locked) ch.push({ name: 'القفل', value: n.locked ? '🔒 انقفل' : '🔓 انفتح' });
  if (o.rateLimitPerUser !== n.rateLimitPerUser) ch.push({ name: 'الوضع البطيء', value: `${o.rateLimitPerUser || 0}ث ➜ ${n.rateLimitPerUser || 0}ث` });
  if (!ch.length) return;
  const ex = await executor(n.guild, AuditLogEvent.ThreadUpdate, n.id);
  sendLog(n.guild, '🧵 تحديث ثريد', C.yellow, `${n}`, [...ch, { name: 'بواسطة', value: by(ex) }]);
});

// أوامر المشرفين (سلاش): تنسجل بقسم "أمر المشرف المستخدم"
const MOD_CMDS = new Set(['ban', 'unban', 'kick', 'timeout', 'mute', 'untimeout', 'unmute', 'clear', 'slowmode', 'lock', 'unlock']);
client.on(Events.InteractionCreate, (i) => {
  if (!i.isChatInputCommand() || !i.guild || !MOD_CMDS.has(i.commandName)) return;
  const val = (o) => (o.type === 6 ? `<@${o.value}>` : o.type === 7 ? `<#${o.value}>` : o.type === 8 ? `<@&${o.value}>` : o.value);
  const opts = (i.options?.data || []).map((o) => `${o.name}: ${val(o)}`).join('\n').slice(0, 900);
  sendLog(i.guild, '🧰 أمر المشرف المستخدم', C.blue, `${i.user} استخدم \`/${i.commandName}\``, [
    { name: 'الروم', value: i.channel ? `${i.channel}` : '—', inline: true },
    ...(opts ? [{ name: 'الخيارات', value: opts }] : []),
  ], i.user);
});

/* ===================== الصوت ===================== */

client.on(Events.VoiceStateUpdate, async (o, n) => {
  const g = n.guild, m = n.member;
  if (!m) return;

  if (!o.channelId && n.channelId)
    return sendLog(g, '🔊 انضمام للصوت', C.green, `${m}`, [{ name: 'الروم', value: `${n.channel}` }], m.user);

  if (o.channelId && !n.channelId) {
    const ex = await executor(g, AuditLogEvent.MemberDisconnect);
    if (ex)
      return sendLog(g, '🔌 قطع الصوت', C.orange, `${m}`, [
        { name: 'من', value: `${o.channel}`, inline: true }, { name: 'بواسطة', value: by(ex), inline: true },
      ], m.user);
    return sendLog(g, '🔇 مغادرة الصوت', C.red, `${m}`, [{ name: 'الروم', value: `${o.channel}` }], m.user);
  }

  if (o.channelId !== n.channelId) {
    const ex = await executor(g, AuditLogEvent.MemberMove);
    return sendLog(g, '↔️ نقل في الصوت', C.blue, `${m}`, [
      { name: 'من', value: `${o.channel}`, inline: true },
      { name: 'إلى', value: `${n.channel}`, inline: true },
      { name: 'بواسطة', value: ex ? by(ex) : 'العضو نفسه', inline: true },
    ], m.user);
  }

  // التبديل / الحالة الصوتية
  // سيرفر ميوت / سيرفر دفن: يبين الروم، العضو، ومنو سوّى/شال
  const serverAction = async (key, onTitle, offTitle, onWho, offWho) => {
    if (o[key] === n[key]) return;
    const ex = await executor(g, AuditLogEvent.MemberUpdate, m.id);
    const roomId = n.channelId || o.channelId;
    sendLog(
      g,
      n[key] ? onTitle : offTitle,
      n[key] ? C.red : C.green,
      '',
      [
        { name: 'العضو', value: `${m}`, inline: true },
        { name: 'الروم', value: roomId ? `<#${roomId}>` : '—', inline: true },
        { name: n[key] ? onWho : offWho, value: ex ? by(ex) : 'غير معروف', inline: true },
      ],
      m.user
    );
  };
  await serverAction('serverMute', '🔇 سيرفر ميوت في الصوت', '🔊 فك سيرفر ميوت من الصوت', 'اللي كتمه', 'اللي شال الكتم');
  await serverAction('serverDeaf', '🎧 سيرفر دفن في الصوت', '🔊 فك سيرفر دفن من الصوت', 'اللي انطاه دفن', 'اللي شال الدفن');

  const st = [];
  const chk = (k, label) => { if (o[k] !== n[k]) st.push(`${label}: ${n[k] ? '✅ تشغيل' : '❌ إيقاف'}`); };
  // تشغيل/إيقاف البث والكاميرا ما ينسجل باللوق (مطفي)
  chk('suppress', 'كتم المنصة');
  if (st.length)
    sendLog(g, '🎙️ حالة الصوت', C.yellow, `${m} في ${n.channelId ? `<#${n.channelId}>` : '—'}\n${st.join('\n')}`, [], m.user);
});

/* ===================== مخزن إعدادات لكل سيرفر (يستخدمه الفلود والليفل) ===================== */

const num = (v, min, max, d) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d;
};

function makeStore(file, defaults, sanitize) {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { saved = {}; }
  const idOf = (g) => (typeof g === 'string' ? g : g?.id);
  const get = (g) => ({ ...defaults, ...(saved[idOf(g)] || {}) });
  const save = (guildId, patch = {}) => {
    saved[guildId] = { ...(saved[guildId] || {}), ...sanitize(patch) };
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify(saved, null, 2));
      fs.renameSync(file + '.tmp', file);
    } catch (err) { console.error(`${path.basename(file)} save error:`, err.message); }
    return get(guildId);
  };
  return { get, save };
}

/* ===================== نظام الفلات (anti-flood) ===================== */

const FLOOD_DEFAULTS = { on: true, messages: 5, seconds: 5, timeoutMin: 10 };
const floodStore = makeStore(path.join(__dirname, 'flood.json'), FLOOD_DEFAULTS, (p) => {
  const o = {};
  if ('on' in p) o.on = p.on === true;
  if ('messages' in p) o.messages = num(p.messages, 3, 20, FLOOD_DEFAULTS.messages);
  if ('seconds' in p) o.seconds = num(p.seconds, 2, 60, FLOOD_DEFAULTS.seconds);
  if ('timeoutMin' in p) o.timeoutMin = num(p.timeoutMin, 1, 1440, FLOOD_DEFAULTS.timeoutMin);
  return o;
});
const getFlood = floodStore.get;
const saveFlood = floodStore.save;

/* ===================== الحماية: روابط + صور تهكير ===================== */

const csv = (v) => (v || '').split(',').map((x) => x.trim()).filter(Boolean);
// القيم الافتراضية (تنأخذ من .env إذا موجودة) — وكل سيرفر يكدر يغيرها من لوحة التحكم
const PROT_DEFAULTS = {
  on: process.env.PROTECTION !== 'off',   // تشغيل/إيقاف الحماية كلها
  links: true,                            // حماية الروابط
  images: true,                           // حماية صور التهكير (صور بعدة رومات)
  allowedDomains: csv(process.env.ALLOWED_DOMAINS || 'tenor.com,giphy.com').map((d) => d.toLowerCase()),
  whitelistRoles: csv(process.env.PROTECTION_WHITELIST_ROLES),       // رتب مسموح لها بالروابط
  whitelistChannels: csv(process.env.PROTECTION_WHITELIST_CHANNELS), // رومات مسموح فيها بالروابط
  imgChannels: 3,     // نفس الشخص يدز صور بهالعدد من الرومات المختلفة = حساب مهكر
  imgWindowSec: 60,   // خلال كم ثانية
};

// إعدادات الحماية لكل سيرفر: { guildId: { ...حقول مغيّرة فقط } }
const PROT_FILE = path.join(__dirname, 'protection.json');
let protSaved = {};
try { protSaved = JSON.parse(fs.readFileSync(PROT_FILE, 'utf8')); } catch { protSaved = {}; }

// يرجع الإعدادات الفعلية للسيرفر (الافتراضي + اللي غيّره الأدمن)
function getProt(guildOrId) {
  const id = typeof guildOrId === 'string' ? guildOrId : guildOrId?.id;
  const c = { ...PROT_DEFAULTS, ...(protSaved[id] || {}) };
  c.imgWindow = c.imgWindowSec * 1000;
  return c;
}

const asIdList = (v) => (Array.isArray(v) ? v : String(v || '').split(','))
  .map((x) => String(x).trim()).filter((x) => /^\d{15,25}$/.test(x));
const asDomainList = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,\s]+/))
  .map((x) => String(x).trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[\/?#:]/)[0])
  .filter((x) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(x));

// يتحقق من المدخلات ويحفظها (يستخدمها أمر السلاش ولوحة التحكم). يرجع الإعدادات الجديدة.
function saveProt(guildId, patch = {}) {
  const cur = { ...(protSaved[guildId] || {}) };
  if ('on' in patch) cur.on = !!patch.on;
  if ('links' in patch) cur.links = !!patch.links;
  if ('images' in patch) cur.images = !!patch.images;
  if ('allowedDomains' in patch) cur.allowedDomains = asDomainList(patch.allowedDomains);
  if ('whitelistRoles' in patch) cur.whitelistRoles = asIdList(patch.whitelistRoles);
  if ('whitelistChannels' in patch) cur.whitelistChannels = asIdList(patch.whitelistChannels);
  if ('imgChannels' in patch) cur.imgChannels = Math.max(2, Math.min(10, parseInt(patch.imgChannels, 10) || PROT_DEFAULTS.imgChannels));
  if ('imgWindowSec' in patch) cur.imgWindowSec = Math.max(10, Math.min(600, parseInt(patch.imgWindowSec, 10) || PROT_DEFAULTS.imgWindowSec));
  protSaved[guildId] = cur;
  try {
    fs.writeFileSync(PROT_FILE + '.tmp', JSON.stringify(protSaved, null, 2));
    fs.renameSync(PROT_FILE + '.tmp', PROT_FILE);
  } catch (err) { console.error('protection save error:', err.message); }
  return getProt(guildId);
}

const LINK_RE = /(?:https?:\/\/|www\.)[^\s<>]+|discord(?:app)?\.(?:gg|com\/invite)\/[^\s<>]+|\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|gg|xyz|ru|tv|app|link|site|top|club|online|shop|click|info|live|fun)\b(?:\/[^\s<>]*)?/gi;

const hostOf = (link) => link.replace(/^[a-z]+:\/\//i, '').replace(/^www\./i, '').split(/[\/?#:]/)[0].toLowerCase();
const hostAllowed = (h, pc) => pc.allowedDomains.some((d) => h === d || h.endsWith('.' + d));
const findBadLink = (text, pc) => (text.match(LINK_RE) || []).find((l) => !hostAllowed(hostOf(l), pc)) || null;

function isExempt(member, pc) {
  if (!member) return false;
  if (member.id === member.guild.ownerId) return true;
  const p = member.permissions;
  if (p.has(PermissionFlagsBits.Administrator) || p.has(PermissionFlagsBits.ManageMessages) || p.has(PermissionFlagsBits.KickMembers)) return true;
  return pc.whitelistRoles.some((r) => member.roles.cache.has(r));
}

const isImage = (a) => (a.contentType || '').startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(a.name || '');
const imgTrack = new Map();      // guild-user -> [{ msg, t }]
const punished = new Set();      // أعضاء انعاقبوا قبل شوي (يمنع تكرار الإجراء)
const flagged = new Set();       // رسائل مخالفة (حتى ما تاخذ XP)

function trackImages(msg, pc) {
  if (![...msg.attachments.values()].some(isImage)) return null;
  const key = `${msg.guild.id}-${msg.author.id}`;
  const now = Date.now();
  const list = (imgTrack.get(key) || []).filter((x) => now - x.t < pc.imgWindow);
  list.push({ msg, t: now });
  imgTrack.set(key, list);
  const chans = new Set(list.map((x) => x.msg.channelId));
  return chans.size >= pc.imgChannels ? list.map((x) => x.msg) : null;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, list] of imgTrack) if (!list.some((x) => now - x.t < 10 * 60 * 1000)) imgTrack.delete(k);
}, 5 * 60 * 1000);

// يرجع true إذا الرسالة مخالفة وتم التعامل معها
async function protect(msg, edited = false) {
  if (!msg.guild || !msg.author || msg.author.bot || msg.webhookId || msg.system) return false;
  if (!premium.isPremium(msg.guild.id)) return false; // بريميوم
  const pc = getProt(msg.guild);
  if (!pc.on) return false;
  if (pc.whitelistChannels.includes(msg.channelId)) return false;
  if (msg.member && isExempt(msg.member, pc)) return false;

  const key = `${msg.guild.id}-${msg.author.id}`;
  if (punished.has(key)) { flagged.add(msg.id); msg.delete().catch(() => {}); return true; }

  let reason = null;
  let toDelete = [msg];
  const bad = pc.links && msg.content ? findBadLink(msg.content, pc) : null;
  if (bad) {
    reason = 'نشر رابط';
  } else if (pc.images && !edited) {
    const spam = trackImages(msg, pc);
    if (spam) {
      reason = `صور بعدة رومات خلال ثواني (احتمال حساب مهكر)`;
      toDelete = spam;
    }
  }
  if (!reason) return false;

  flagged.add(msg.id);
  const member = msg.member || (await msg.guild.members.fetch(msg.author.id).catch(() => null));
  if (member && isExempt(member, pc)) { flagged.delete(msg.id); return false; }

  // الروابط: نمسح الرسالة بس، بدون طرد ولا تايم أوت
  if (bad) {
    msg.delete().catch(() => {});
    const shownLink = (msg.content || '').replace(/`/g, "'").slice(0, 900);
    sendLog(msg.guild, '🛡️ حماية: انمسحت رسالة فيها رابط', C.orange,
      `${msg.author} (${msg.author.tag})`, [
        { name: 'الروم', value: `<#${msg.channelId}>`, inline: true },
        { name: 'المحتوى', value: '```' + shownLink + '```' },
      ], msg.author);
    return true;
  }

  punished.add(key);
  setTimeout(() => punished.delete(key), 30 * 1000);
  imgTrack.delete(key);

  for (const m of toDelete) m.delete().catch(() => {});

  await msg.author.send(`🚫 تم طردك من **${msg.guild.name}** بسبب: ${reason}.`).catch(() => {});

  let kicked = false;
  if (member?.kickable) {
    kicked = await member.kick(`حماية تلقائية | ${reason}`).then(() => true).catch(() => false);
  }

  const shown = (msg.content || '— (صور)').replace(/`/g, "'").slice(0, 900);
  sendLog(msg.guild, kicked ? '🛡️ حماية: تم الطرد' : '🛡️ حماية: انحذفت الرسالة (ما قدرت أطرده)', C.red,
    `${msg.author} (${msg.author.tag})`, [
      { name: 'السبب', value: reason, inline: true },
      { name: 'الروم', value: `<#${msg.channelId}>`, inline: true },
      { name: 'المحتوى', value: '```' + shown + '```' },
    ], msg.author);
  return true;
}

client.on(Events.MessageCreate, (msg) => { protect(msg).catch((e) => console.error('protect:', e.message)); });

client.on(Events.MessageUpdate, async (oldM, newM) => {
  try {
    if (newM.partial) newM = await newM.fetch();
    if (!newM.guild || oldM.content === newM.content) return;
    await protect(newM, true);
  } catch {}
});

const buckets = new Map();

client.on(Events.MessageCreate, async (msg) => {
  if (!msg.guild || msg.author.bot) return;
  if (msg.member?.permissions.has(PermissionFlagsBits.Administrator)) return;
  if (!premium.isPremium(msg.guild.id)) return; // بريميوم
  const FLOOD = getFlood(msg.guild);
  if (!FLOOD.on) return;

  const key = `${msg.guild.id}-${msg.author.id}`;
  const now = Date.now();
  const list = (buckets.get(key) || []).filter((x) => now - x.t < FLOOD.seconds * 1000);
  list.push({ t: now, id: msg.id, ch: msg.channelId });
  buckets.set(key, list);

  if (list.length >= FLOOD.messages) {
    buckets.delete(key);
    try {
      await msg.member.timeout(FLOOD.timeoutMin * 60 * 1000, 'فلات (سبام)');
      const sameChannel = list.filter((x) => x.ch === msg.channelId).map((x) => x.id);
      await msg.channel.bulkDelete(sameChannel, true).catch(() => {});
      const warn = await msg.channel.send(`🚫 ${msg.author} تم إعطاؤك مهلة ${FLOOD.timeoutMin} دقائق بسبب الفلات.`);
      setTimeout(() => warn.delete().catch(() => {}), 6000);
      sendLog(msg.guild, '🚫 فلات (سبام)', C.orange, `${msg.author}`, [
        { name: 'الإجراء', value: `مهلة ${FLOOD.timeoutMin} دقائق + حذف الرسائل`, inline: true },
        { name: 'الروم', value: `${msg.channel}`, inline: true },
      ], msg.author);
    } catch (e) {
      console.error('flood:', e.message);
    }
  }
});

/* ===================== نظام التذاكر ===================== */

// إعدادات التذاكر لكل سيرفر (تتغير من لوحة التحكم)
// الروم والكاتيجوري يتحددون من إعدادات الرومات: ticketpanel (روم الرسالة) و ticket (كاتيجوري التذاكر)
const TICKET_DEFAULTS = {
  title: '🎫 الدعم الفني',
  description: 'اضغط على الزر بالأسفل لفتح تذكرة وسيرد عليك الفريق قريباً.',
  buttonLabel: 'فتح تذكرة',
  openMessage: 'تم فتح التذكرة، اكتب مشكلتك وانتظر الرد.',
  panelChannelId: '',   // آخر روم انرسلت فيه رسالة الفتح (يتحدث تلقائياً)
  panelMessageId: '',   // آخر رسالة فتح (حتى تنحذف القديمة عند الإرسال من جديد)
};
const ticketStore = makeStore(path.join(__dirname, 'tickets.json'), TICKET_DEFAULTS, (p) => {
  const o = {};
  const t = (v, max) => String(v ?? '').trim().slice(0, max);
  if ('title' in p) o.title = t(p.title, 200) || TICKET_DEFAULTS.title;
  if ('description' in p) o.description = t(p.description, 2000) || TICKET_DEFAULTS.description;
  if ('buttonLabel' in p) o.buttonLabel = t(p.buttonLabel, 80) || TICKET_DEFAULTS.buttonLabel;
  if ('openMessage' in p) o.openMessage = t(p.openMessage, 2000) || TICKET_DEFAULTS.openMessage;
  if ('panelChannelId' in p) o.panelChannelId = /^\d{15,25}$/.test(String(p.panelChannelId)) ? String(p.panelChannelId) : '';
  if ('panelMessageId' in p) o.panelMessageId = /^\d{15,25}$/.test(String(p.panelMessageId)) ? String(p.panelMessageId) : '';
  return o;
});
const getTicketCfg = ticketStore.get;
const saveTicketCfg = ticketStore.save;

// يرسل رسالة فتح التذكرة للروم المحدد (أو channelId إذا انعطى). يرجع { ok, channel?, error? }
async function sendTicketPanel(guild, channelId = null) {
  try {
    const id = channelId || gset(guild, 'ticketpanel');
    const ch = id && guild.channels.cache.get(id);
    if (!ch || !ch.isTextBased()) return { ok: false, error: 'حدد روم رسالة فتح التذاكر أول' };
    const perms = ch.permissionsFor(guild.members.me);
    if (!perms?.has(['ViewChannel', 'SendMessages', 'EmbedLinks']))
      return { ok: false, error: 'البوت ما عنده صلاحية الإرسال بهذا الروم' };

    const c = getTicketCfg(guild);
    const embed = new EmbedBuilder().setColor(C.blue).setTitle(c.title).setDescription(c.description);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket_open').setLabel(c.buttonLabel).setEmoji('🎫').setStyle(ButtonStyle.Primary)
    );

    // احذف رسالة الفتح القديمة حتى ما تتكرر
    const oldCh = c.panelChannelId && guild.channels.cache.get(c.panelChannelId);
    if (oldCh && c.panelMessageId) oldCh.messages.delete(c.panelMessageId).catch(() => {});

    const sent = await ch.send({ embeds: [embed], components: [row] });
    saveTicketCfg(guild.id, { panelChannelId: ch.id, panelMessageId: sent.id });
    return { ok: true, channel: ch };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

client.on(Events.MessageCreate, async (msg) => {
  if (!msg.guild || msg.author.bot) return;
  if (msg.content !== '!ticket-panel') return;
  if (!msg.member.permissions.has(PermissionFlagsBits.Administrator)) return;

  // يرسل للروم المحدد بالإعدادات، وإذا ما محدد يرسل بنفس الروم
  const r = await sendTicketPanel(msg.guild, gset(msg.guild, 'ticketpanel') || msg.channel.id);
  if (!r.ok) return msg.reply(`❌ ${r.error}`).catch(() => {});
  msg.delete().catch(() => {});
});

client.on(Events.InteractionCreate, async (i) => {
  if (!i.isButton()) return;

  if (i.customId === 'ticket_open') {
    const existing = i.guild.channels.cache.find((c) => c.topic === `ticket:${i.user.id}`);
    if (existing) return i.reply({ content: `عندك تذكرة مفتوحة: ${existing}`, ephemeral: true });

    const overwrites = [
      { id: i.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: i.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] },
    ];
    const support = supportRoles(i.guild);
    for (const roleId of support)
      overwrites.push({ id: roleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });

    const ch = await i.guild.channels.create({
      name: `ticket-${i.user.username}`.slice(0, 90),
      type: ChannelType.GuildText,
      parent: gset(i.guild, 'ticket') || null,
      topic: `ticket:${i.user.id}`,
      permissionOverwrites: overwrites,
    });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket_close').setLabel('إغلاق التذكرة').setEmoji('🔒').setStyle(ButtonStyle.Danger)
    );
    await ch.send({
      content: `${i.user} ${support.map((id) => `<@&${id}>`).join(' ')}`,
      embeds: [new EmbedBuilder().setColor(C.green).setDescription(getTicketCfg(i.guild).openMessage)],
      components: [row],
    });
    sendLog(i.guild, '🎫 فتح تذكرة', C.green, `${i.user} ➜ ${ch}`, [], i.user);
    return i.reply({ content: `تم فتح تذكرتك: ${ch}`, ephemeral: true });
  }

  if (i.customId === 'ticket_close') {
    const isStaff =
      i.member.permissions.has(PermissionFlagsBits.ManageChannels) ||
      supportRoles(i.guild).some((id) => i.member.roles.cache.has(id)) ||
      i.channel.topic === `ticket:${i.user.id}`;
    if (!isStaff) return i.reply({ content: 'ما تقدر تغلق هذي التذكرة.', ephemeral: true });

    await i.reply('🔒 سيتم إغلاق التذكرة بعد 5 ثواني...');
    sendLog(i.guild, '🔒 إغلاق تذكرة', C.red, `#${i.channel.name}`, [{ name: 'بواسطة', value: `${i.user}` }], i.user);
    setTimeout(() => i.channel.delete().catch(() => {}), 5000);
  }
});

/* ===================== نظام الليفل (XP): كتابة + فويس ===================== */

const LEVELS = {
  prefix: '!',
  file: path.join(__dirname, 'levels.json'),
};

// إعدادات الليفل لكل سيرفر (تتغير من لوحة التحكم)
const LEVEL_DEFAULTS = {
  on: true,
  msgXpMin: 15,        // XP عشوائي لكل رسالة (من)
  msgXpMax: 25,        // (إلى)
  msgCooldownSec: 60,  // أقل مدة بين رسالتين تعطي XP
  voiceXpPerMin: 10,   // XP لكل دقيقة بالفويس
  publicBoard: false,  // لوحة المتصدرين العامة على الموقع
};
const levelStore = makeStore(path.join(__dirname, 'levelcfg.json'), LEVEL_DEFAULTS, (p) => {
  const o = {};
  if ('on' in p) o.on = p.on === true;
  if ('publicBoard' in p) o.publicBoard = p.publicBoard === true;
  if ('msgXpMin' in p) o.msgXpMin = num(p.msgXpMin, 1, 500, LEVEL_DEFAULTS.msgXpMin);
  if ('msgXpMax' in p) o.msgXpMax = num(p.msgXpMax, 1, 1000, LEVEL_DEFAULTS.msgXpMax);
  if ('msgCooldownSec' in p) o.msgCooldownSec = num(p.msgCooldownSec, 0, 3600, LEVEL_DEFAULTS.msgCooldownSec);
  if ('voiceXpPerMin' in p) o.voiceXpPerMin = num(p.voiceXpPerMin, 0, 500, LEVEL_DEFAULTS.voiceXpPerMin);
  return o;
});
const getLevelCfg = (g) => {
  const c = levelStore.get(g);
  c.msgXpMax = Math.max(c.msgXpMin, c.msgXpMax); // الحد الأعلى ما يصير أقل من الأدنى
  return c;
};
const saveLevelCfg = levelStore.save;

let levelsData = {};
try { levelsData = JSON.parse(fs.readFileSync(LEVELS.file, 'utf8')); } catch { levelsData = {}; }
let levelsDirty = false;

function saveLevels() {
  if (!levelsDirty) return;
  try {
    fs.writeFileSync(LEVELS.file + '.tmp', JSON.stringify(levelsData));
    fs.renameSync(LEVELS.file + '.tmp', LEVELS.file);
    levelsDirty = false;
  } catch (e) {
    console.error('levels save:', e.message);
  }
}
setInterval(saveLevels, 30 * 1000);
process.on('SIGINT', () => { saveLevels(); process.exit(0); });

const xpForNext = (lvl) => 5 * lvl * lvl + 50 * lvl + 100;

function levelFromXp(totalXp) {
  let level = 0, left = totalXp, need = xpForNext(0);
  while (left >= need) { left -= need; level++; need = xpForNext(level); }
  return { level, current: left, need };
}

// مجموع XP اللازم للوصول لبداية ليفل معين
function xpAtLevel(level) {
  let total = 0;
  for (let l = 0; l < level; l++) total += xpForNext(l);
  return total;
}

// نص تهنئة الليفل (نفس النص للرسائل الحقيقية وأمر الاختبار)
const levelUpText = (user, level, guild) =>
  fillMsg(getMsg('levelup', guild).text, { user: `${user}`, level });

function getLevelUser(guildId, userId) {
  if (!levelsData[guildId]) levelsData[guildId] = {};
  if (!levelsData[guildId][userId]) levelsData[guildId][userId] = { xp: 0, msgs: 0, voice: 0 };
  return levelsData[guildId][userId];
}

// يضيف XP ويرجع الليفل القديم والجديد
function addXp(guildId, userId, amount) {
  const u = getLevelUser(guildId, userId);
  const before = levelFromXp(u.xp).level;
  u.xp += amount;
  levelsDirty = true;
  const after = levelFromXp(u.xp).level;
  return { u, before, after };
}

function getRank(guildId, userId) {
  const sorted = Object.entries(levelsData[guildId] || {}).sort((a, b) => b[1].xp - a[1].xp);
  const idx = sorted.findIndex(([id]) => id === userId);
  return { rank: idx + 1, total: sorted.length, sorted };
}

// أعلى الأعضاء (يستخدمها الموقع)
function getLeaderboard(guildId, limit = 50) {
  return Object.entries(levelsData[guildId] || {})
    .sort((a, b) => b[1].xp - a[1].xp)
    .slice(0, limit)
    .map(([id, d], i) => {
      const l = levelFromXp(d.xp);
      return { rank: i + 1, id, xp: d.xp, level: l.level, current: l.current, need: l.need, msgs: d.msgs || 0, voice: d.voice || 0 };
    });
}
// تعيين ليفل عضو من الموقع
function setUserLevel(guildId, userId, level) {
  const u = getLevelUser(guildId, userId);
  const old = levelFromXp(u.xp).level;
  const next = Math.max(0, Math.min(1000, parseInt(level, 10) || 0));
  u.xp = xpAtLevel(next);
  levelsDirty = true;
  saveLevels();
  return { old, next };
}
function resetUserLevel(guildId, userId) {
  if (!levelsData[guildId]?.[userId]) return false;
  levelsData[guildId][userId] = { xp: 0, msgs: 0, voice: 0 };
  levelsDirty = true;
  saveLevels();
  return true;
}

const progressBar = (cur, need, size = 12) => {
  const filled = Math.round((cur / need) * size);
  return '▰'.repeat(filled) + '▱'.repeat(size - filled);
};

const fmtVoice = (min) => `${Math.floor(min / 60)} ساعة و ${min % 60} دقيقة`;

// يرسل تهنئة الليفل بروم الليفل المحدد (وإذا ما انحدد يرسلها بالروم الاحتياطي)
function sendLevelUp(guild, fallbackChannel, text) {
  const ch = guild.channels.cache.get(gset(guild, 'level')) || fallbackChannel;
  if (ch) ch.send({ content: text, allowedMentions: { parse: ['users'] } }).catch(() => {});
}

const lastXpMsg = new Map();

// ---- XP من الكتابة + الأوامر ----
client.on(Events.MessageCreate, async (msg) => {
  if (!msg.guild || msg.author.bot) return;
  if (flagged.has(msg.id)) return; // رسالة مخالفة للحماية ما تاخذ XP
  const lc = getLevelCfg(msg.guild);

  // أوامر الليفل صارت سلاش (/level و /top) — الرسائل اللي تبدي بـ ! ما تاخذ XP
  if (msg.content.startsWith(LEVELS.prefix)) return;

  // XP من الرسائل مع كولداون
  const key = `${msg.guild.id}-${msg.author.id}`;
  const now = Date.now();
  if (!lc.on) return;
  if (now - (lastXpMsg.get(key) || 0) < lc.msgCooldownSec * 1000) return;
  lastXpMsg.set(key, now);

  const [min, max] = [lc.msgXpMin, lc.msgXpMax];
  const gain = Math.floor(Math.random() * (max - min + 1)) + min;
  const { u, before, after } = addXp(msg.guild.id, msg.author.id, gain);
  u.msgs++;
  if (after > before)
    sendLevelUp(msg.guild, msg.channel, levelUpText(msg.author, after, msg.guild));
});

// ---- XP من الفويس (كل دقيقة) ----
setInterval(() => {
  for (const guild of client.guilds.cache.values()) {
    const lc = getLevelCfg(guild);
    if (!lc.on || !lc.voiceXpPerMin) continue;
    for (const vc of guild.channels.cache.filter((c) => c.isVoiceBased()).values()) {
      if (vc.id === guild.afkChannelId) continue;
      const humans = vc.members.filter((m) => !m.user.bot);
      if (humans.size < 2) continue; // لازم يكون في أحد ثاني معه
      for (const m of humans.values()) {
        if (m.voice.selfDeaf || m.voice.serverDeaf) continue; // مسوّي ديفن ما ياخذ XP
        const { u } = addXp(guild.id, m.id, lc.voiceXpPerMin);
        u.voice++; // الفويس يزيد XP بصمت بدون رسالة تهنئة
      }
    }
  }
}, 60 * 1000);

/* ===================== إشعارات تيك توك (فيديو جديد / بث) ===================== */

const TT = {
  user: process.env.TIKTOK_USERNAME || '',   // ممكن أكثر من يوزر مفصولين بفاصلة: a,b,c
  channel: process.env.TIKTOK_CHANNEL_ID,
  everyMs: 60 * 1000,                 // كل كم يفحص (دقيقة)
  liveCooldown: 30 * 60 * 1000,       // ما يعيد إشعار البث قبل 30 دقيقة
  file: path.join(__dirname, 'tiktok-state.json'),
};

// حالة التيك توك لكل سيرفر: { guildId: { videoCount, live, lastLiveAt } }
let ttState = {};
try { ttState = JSON.parse(fs.readFileSync(TT.file, 'utf8')); } catch { ttState = {}; }
if (Object.values(ttState).some((v) => !v || typeof v !== 'object')) ttState = {}; // الشكل القديم (سيرفر واحد) نبدي منه من الصفر

// كاش قصير حتى إذا أكثر من سيرفر نفس الحساب ما نكرر الطلب
const _fetchCache = new Map();
async function cachedFetch(key, fn, ttl = 25 * 1000) {
  const hit = _fetchCache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  const v = await fn();
  _fetchCache.set(key, { t: Date.now(), v });
  return v;
}
const saveTT = () => { try { fs.writeFileSync(TT.file, JSON.stringify(ttState)); } catch {} };

// يجيب بيانات الحساب من صفحة التيك توك
async function ttPage(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  const html = await res.text();
  const m = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)<\/script>/s);
  if (!m) throw new Error(`ما لقيت بيانات الصفحة (HTTP ${res.status}) - يمكن تيك توك حاظر الطلب`);
  return JSON.parse(m[1])?.__DEFAULT_SCOPE__ || {};
}

const fetchTikTok = (user) => cachedFetch(`tt:${user}`, () => fetchTikTokRaw(user));
async function fetchTikTokRaw(user) {
  const scope = await ttPage(`https://www.tiktok.com/@${user}`);
  const info = scope['webapp.user-detail']?.userInfo;
  if (!info) throw new Error('ما لقيت معلومات الحساب - تأكد من اليوزر');

  const roomId = info.user?.roomId;
  let live = !!roomId && roomId !== '0';

  // فحص إضافي من صفحة اللايف نفسها (وياخذ صورة البث إذا لايف)
  let liveCover = null, liveTitle = '';
  try {
    const ls = await ttPage(`https://www.tiktok.com/@${user}/live`);
    const room = ls['webapp.live-detail']?.liveRoomUserInfo?.liveRoom;
    if (!live) live = room?.status === 2;
    if (live) { liveCover = room?.coverUrl || room?.cover || null; liveTitle = room?.title || ''; }
  } catch {}

  return {
    videoCount: Number(info.statsV2?.videoCount ?? info.stats?.videoCount ?? 0),
    live,
    nickname: info.user?.nickname || user,
    avatar: info.user?.avatarLarger || info.user?.avatarMedium || null,
    liveCover,
    liveTitle,
  };
}

// يرسل الإشعار (@everyone + نص + امبد) بنفس شكل NotifyMe
async function announceTikTok(type, data = {}, videoUrl = null, guild, userOverride = null) {
  const user = userOverride || ttUserOf(guild);
  const targets = [guild.channels.cache.get(gset(guild, 'tiktok'))].filter(Boolean);
  if (!targets.length) return console.error(`tiktok: ما في روم إشعارات محدد بسيرفر ${guild.name}`);

  const isLive = type === 'live';
  const name = data.nickname || user;
  const profile = `https://www.tiktok.com/@${user}`;
  const url = isLive ? `${profile}/live` : (videoUrl || profile);

  const tm = getMsg(isLive ? 'tiktok_live' : 'tiktok_video', guild, user);
  const text = rtlText(fillMsg(tm.text, { name }));

  const embed = new EmbedBuilder()
    .setColor(msgColor(tm.color))
    .setAuthor({ name, iconURL: data.avatar || undefined, url: profile });

  // الصورة الكبيرة: ارفع صورة بأمر /socialimage (لكل سيرفر صورته)،
  // وإذا ما موجودة ياخذ صورة حسابك من تيك توك
  const files = [];
  const timg = guildImageOf('tiktok', guild);
  const uimg = userImageOf('tiktok', guild, user);
  if (isLive && data.liveCover) {
    embed.setImage(data.liveCover);                 // صورة البث نفسه (الأولوية الأولى)
  } else if (uimg) {
    files.push(new AttachmentBuilder(uimg.file, { name: uimg.name }));
    embed.setImage(`attachment://${uimg.name}`);    // صورة خاصة بهذا اليوزر
  } else if (timg) {
    files.push(new AttachmentBuilder(timg.file, { name: timg.name }));
    embed.setImage(`attachment://${timg.name}`);
  } else if (data.avatar) {
    embed.setImage(data.avatar);
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel(isLive ? 'Watch Stream' : 'Watch Video').setStyle(ButtonStyle.Link).setURL(url),
    new ButtonBuilder().setLabel('TikTok').setStyle(ButtonStyle.Link).setURL(profile)
  );

  for (const ch of targets) {
    await ch.send({
      content: `@everyone\n${text}`,
      embeds: [embed],
      components: [row],
      files,
      allowedMentions: { parse: ['everyone'] },
    }).catch((e) => console.error(`tiktok send (${ch.guild.name}):`, e.message));
  }
}

async function checkTikTok() {
  for (const g of client.guilds.cache.values()) {
    const users = ttUsersOf(g);
    if (!users.length) continue;
    const gs = (ttState[g.id] ||= {});
    // الشكل القديم (يوزر واحد): ننقله تحت اليوزر الأول
    if (gs.videoCount !== undefined && !gs.users) {
      gs.users = { [users[0]]: { videoCount: gs.videoCount, live: gs.live, lastLiveAt: gs.lastLiveAt } };
      delete gs.videoCount; delete gs.live; delete gs.lastLiveAt;
    }
    gs.users ||= {};

    for (const user of users) {
      try {
        const d = await fetchTikTok(user);
        const st = (gs.users[user] ||= {});
        console.log(`tiktok [${g.name}] @${user}: فيديوهات=${d.videoCount} لايف=${d.live}`);
        const firstRun = st.videoCount === undefined;

        // فيديو جديد: زاد عدد الفيديوهات
        if (!firstRun && d.videoCount > st.videoCount) await announceTikTok('video', d, null, g, user);

        // بث جديد: صار لايف وقبله ما كان
        if (!firstRun && d.live && !st.live && Date.now() - (st.lastLiveAt || 0) > TT.liveCooldown) {
          await announceTikTok('live', d, null, g, user);
          st.lastLiveAt = Date.now();
        }

        st.videoCount = d.videoCount;
        st.live = d.live;
        saveTT();
      } catch (e) {
        console.error(`tiktok check (${g.name} @${user}):`, e.message);
      }
      if (users.length > 1) await sleep(1500); // فاصل بسيط بين الحسابات حتى تيك توك ما يحظر الطلبات
    }
  }
}

client.once(Events.ClientReady, () => {
  checkTikTok();
  setInterval(checkTikTok, TT.everyMs);
});

/* ===================== إشعارات كيك (بث لايف) ===================== */

const KK = {
  slug: process.env.KICK_USERNAME || '',     // ممكن أكثر من يوزر مفصولين بفاصلة: a,b,c
  clientId: process.env.KICK_CLIENT_ID,
  clientSecret: process.env.KICK_CLIENT_SECRET,
  everyMs: 60 * 1000,                 // كل كم يفحص (دقيقة)
  liveCooldown: 30 * 60 * 1000,       // ما يعيد إشعار البث قبل 30 دقيقة
  file: path.join(__dirname, 'kick-state.json'),
};

// حالة كيك لكل سيرفر: { guildId: { live, lastLiveAt } }
let kkState = {};
try { kkState = JSON.parse(fs.readFileSync(KK.file, 'utf8')); } catch { kkState = {}; }
if (Object.values(kkState).some((v) => !v || typeof v !== 'object')) kkState = {}; // الشكل القديم
const saveKK = () => { try { fs.writeFileSync(KK.file, JSON.stringify(kkState)); } catch {} };

// حسابات تيك توك / كيك المحفوظة من /account (تغلب على قيم .env)
const ACC_FILE = path.join(__dirname, 'accounts.json');
let accSaved = {};
try { accSaved = JSON.parse(fs.readFileSync(ACC_FILE, 'utf8')); } catch { accSaved = {}; }
function saveAcc() {
  try {
    fs.writeFileSync(ACC_FILE + '.tmp', JSON.stringify(accSaved, null, 2));
    fs.renameSync(ACC_FILE + '.tmp', ACC_FILE);
  } catch (err) { console.error('accounts save error:', err.message); }
}
// الشكل القديم كان حساب واحد لكل السيرفرات، نحوله لقيمة افتراضية (_default)
// وكل سيرفر بعدها يحفظ حسابه الخاص: accSaved.tiktok[guildId] / accSaved.kick[guildId]
if (typeof accSaved.tiktok === 'string' || typeof accSaved.kick === 'string') {
  accSaved._default = { ...(accSaved._default || {}) };
  for (const k of ['tiktok', 'kick']) {
    if (typeof accSaved[k] === 'string') { accSaved._default[k] = accSaved[k]; accSaved[k] = {}; }
  }
  saveAcc();
}
accSaved.tiktok ||= {};
accSaved.kick ||= {};
// حساب هذا السيرفر: الخاص بيه، وإذا ما محدد ياخذ القديم/الـ .env
const MAX_ACCOUNTS = 10; // أقصى عدد حسابات لكل منصة بالسيرفر الواحد
function normTT(s) { return String(s || '').replace(/^.*tiktok\.com\/@?/i, '').replace('@', '').replace(/[/?].*$/, '').trim(); }
function normKK(s) { return String(s || '').replace(/^.*kick\.com\//i, '').replace('@', '').replace(/[/?].*$/, '').trim().toLowerCase(); }
// يقبل نص (a,b) أو مصفوفة، وينظف اليوزرات ويشيل المكرر
function asAccList(v, norm) {
  const arr = Array.isArray(v) ? v : String(v || '').split(',');
  const out = [];
  for (const x of arr) {
    const n = norm(x);
    if (n && !out.some((y) => y.toLowerCase() === n.toLowerCase())) out.push(n);
  }
  return out;
}
// كل حسابات هذا السيرفر
function ttUsersOf(guild) {
  return guild && guild.id in accSaved.tiktok ? asAccList(accSaved.tiktok[guild.id], normTT) : [];
}
function kkSlugsOf(guild) {
  return guild && guild.id in accSaved.kick ? asAccList(accSaved.kick[guild.id], normKK) : [];
}
// مرة وحدة: الحساب القديم (.env / _default) ينتقل للسيرفر الأصلي بس (أقدم سيرفر دخله البوت)،
// وأي سيرفر ثاني يبدي فاضي ويضيف يوزره بـ /account add
client.once(Events.ClientReady, () => {
  if (accSaved._migrated) return;
  const g = oldestGuild();
  if (!g) return;
  if (!(g.id in accSaved.tiktok)) {
    const l = asAccList(accSaved._default?.tiktok || TT.user, normTT);
    if (l.length) accSaved.tiktok[g.id] = l;
  }
  if (!(g.id in accSaved.kick)) {
    const l = asAccList(accSaved._default?.kick || KK.slug, normKK);
    if (l.length) accSaved.kick[g.id] = l;
  }
  accSaved._migrated = true;
  saveAcc();
});
// سيرفر جديد يدخله البوت: يبدي بدون أي يوزر تيك توك / كيك (حتى لو كان بقايا من دخول سابق)
client.on(Events.GuildCreate, (g) => {
  let changed = false;
  for (const k of ['tiktok', 'kick']) {
    if (accSaved[k] && g.id in accSaved[k]) { delete accSaved[k][g.id]; changed = true; }
  }
  if (changed) saveAcc();
  if (ttState[g.id]) { delete ttState[g.id]; saveTT(); }
  if (kkState[g.id]) { delete kkState[g.id]; saveKK(); }
});
// أول حساب (للتوافق مع لوحة التحكم)
function ttUserOf(guild) { return ttUsersOf(guild)[0] || ''; }
function kkSlugOf(guild) { return kkSlugsOf(guild)[0] || ''; }

// توكن التطبيق (client credentials) من API كيك الرسمي
let kkToken = { value: null, exp: 0 };
async function kickToken(force = false) {
  if (!force && kkToken.value && Date.now() < kkToken.exp - 60000) return kkToken.value;
  if (!KK.clientId || !KK.clientSecret) throw new Error('KICK_CLIENT_ID / KICK_CLIENT_SECRET ناقصين بملف .env');
  const res = await fetch('https://id.kick.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: KK.clientId,
      client_secret: KK.clientSecret,
    }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new Error(`فشل جلب توكن كيك (HTTP ${res.status}) - تأكد من الـ Client ID/Secret`);
  kkToken = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return kkToken.value;
}

async function kickApi(pathAndQuery, retry = true) {
  const res = await fetch(`https://api.kick.com/public/v1${pathAndQuery}`, {
    headers: { Authorization: `Bearer ${await kickToken()}`, Accept: 'application/json' },
  });
  if (res.status === 401 && retry) { await kickToken(true); return kickApi(pathAndQuery, false); }
  if (!res.ok) throw new Error(`كيك رجّع HTTP ${res.status}`);
  return res.json();
}

const fetchKick = (slug) => cachedFetch(`kk:${slug}`, () => fetchKickRaw(slug));
async function fetchKickRaw(slug) {
  const j = await kickApi(`/channels?slug=${encodeURIComponent(slug)}`);
  const ch = j?.data?.[0];
  if (!ch) throw new Error('ما لقيت القناة - تأكد من اليوزر');

  // صورة الحساب (اختياري)
  let avatar = null, name = slug;
  try {
    const u = await kickApi(`/users?id=${ch.broadcaster_user_id}`);
    avatar = u?.data?.[0]?.profile_picture || null;
    name = u?.data?.[0]?.name || name;
    if (!avatar) console.error('kick: ما رجعت صورة صاحب اللايف من الـ API');
  } catch (e) { console.error('kick avatar:', e.message); }

  return {
    live: !!ch.stream?.is_live,
    title: ch.stream_title || '',
    category: ch.category?.name || '',
    viewers: ch.stream?.viewer_count ?? 0,
    streamThumb: ch.stream?.thumbnail || null,      // صورة البث المباشر (فقط إذا لايف)
    thumbnail: ch.stream?.thumbnail || ch.banner_picture || null,
    nickname: name,
    avatar,
  };
}

async function announceKick(data = {}, guild, slugOverride = null) {
  const slug = slugOverride || kkSlugOf(guild);
  const targets = [guild.channels.cache.get(gset(guild, 'kick'))].filter(Boolean);
  if (!targets.length) return console.error(`kick: ما في روم إشعارات محدد بسيرفر ${guild.name}`);

  const name = data.nickname || slug;
  const profile = `https://kick.com/${slug}`;
  const km = getMsg('kick_live', guild, slug);
  const text = rtlText(fillMsg(km.text, { name, title: data.title || '', category: data.category || '' }));

  const embed = new EmbedBuilder()
    .setColor(msgColor(km.color))
    .setAuthor({ name, iconURL: data.avatar || undefined, url: profile });
  if (data.title) embed.setTitle(data.title.slice(0, 250)).setURL(profile);
  if (data.category) embed.addFields({ name: 'القسم', value: data.category, inline: true });

  // الصورة الكبيرة (نفس تيك توك): ارفع صورة بأمر /socialimage (لكل سيرفر صورته)،
  // وإذا ما موجودة ياخذ صورة حسابك من كيك، وإذا بعد ما متوفرة ياخذ صورة البث
  const files = [];
  const kimg = guildImageOf('kick', guild);
  const uimg = userImageOf('kick', guild, slug);
  if (data.streamThumb) {
    embed.setImage(data.streamThumb);               // صورة البث نفسه (الأولوية الأولى)
  } else if (uimg) {
    files.push(new AttachmentBuilder(uimg.file, { name: uimg.name }));
    embed.setImage(`attachment://${uimg.name}`);    // صورة خاصة بهذا اليوزر
  } else if (kimg) {
    files.push(new AttachmentBuilder(kimg.file, { name: kimg.name }));
    embed.setImage(`attachment://${kimg.name}`);
  } else if (data.avatar) {
    embed.setImage(data.avatar);
  } else if (data.thumbnail) {
    embed.setImage(data.thumbnail);
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel('Watch Stream').setStyle(ButtonStyle.Link).setURL(profile),
    new ButtonBuilder().setLabel('Kick').setStyle(ButtonStyle.Link).setURL(profile)
  );

  for (const ch of targets) {
    await ch.send({
      content: `@everyone\n${text}`,
      embeds: [embed],
      components: [row],
      files,
      allowedMentions: { parse: ['everyone'] },
    }).catch((e) => console.error(`kick send (${ch.guild.name}):`, e.message));
  }
}

async function checkKick() {
  if (!KK.clientId || !KK.clientSecret) return;
  for (const g of client.guilds.cache.values()) {
    const slugs = kkSlugsOf(g);
    if (!slugs.length) continue;
    const gs = (kkState[g.id] ||= {});
    // الشكل القديم (يوزر واحد): ننقله تحت اليوزر الأول
    if (gs.live !== undefined && !gs.users) {
      gs.users = { [slugs[0]]: { live: gs.live, lastLiveAt: gs.lastLiveAt } };
      delete gs.live; delete gs.lastLiveAt;
    }
    gs.users ||= {};

    for (const slug of slugs) {
      try {
        const d = await fetchKick(slug);
        const st = (gs.users[slug] ||= {});
        console.log(`kick [${g.name}] ${slug}: لايف=${d.live}`);
        const firstRun = st.live === undefined;

        // بث جديد: صار لايف وقبله ما كان
        if (!firstRun && d.live && !st.live && Date.now() - (st.lastLiveAt || 0) > KK.liveCooldown) {
          await announceKick(d, g, slug);
          st.lastLiveAt = Date.now();
        }

        st.live = d.live;
        saveKK();
      } catch (e) {
        console.error(`kick check (${g.name} ${slug}):`, e.message);
      }
    }
  }
}

client.once(Events.ClientReady, () => {
  checkKick();
  setInterval(checkKick, KK.everyMs);
});

/* ===================== إعدادات كل سيرفر (تتغير من ديسكورد) ===================== */
// كل سيرفر عنده إعداداته. قيم .env القديمة تنطبق تلقائياً على السيرفر اللي فيه نفس الرومات/الرتب.

const SETTINGS_FILE = path.join(__dirname, 'settings.json');
const TXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const CHANNEL_SETTINGS = {
  welcome:   { label: 'روم الترحيب',        types: TXT,                      hint: 'روم نصي',     env: cfg.welcomeChannel },
  rules:     { label: 'روم القوانين',       types: TXT,                      hint: 'روم نصي',     env: cfg.rulesChannel },
  chat:      { label: 'روم الدردشة',        types: TXT,                      hint: 'روم نصي',     env: cfg.chatChannel },
  log:       { label: 'روم اللوق',          types: TXT,                      hint: 'روم نصي',     env: cfg.logChannel },
  level:     { label: 'روم الليفل',         types: TXT,                      hint: 'روم نصي',     env: cfg.levelChannel },
  boost:     { label: 'روم إشعارات البوست',  types: TXT,                      hint: 'روم نصي',     env: process.env.BOOST_CHANNEL_ID },
  tiktok:    { label: 'روم إشعارات تيك توك', types: TXT,                      hint: 'روم نصي',     env: process.env.TIKTOK_CHANNEL_ID },
  kick:      { label: 'روم إشعارات كيك',     types: TXT,                      hint: 'روم نصي',     env: process.env.KICK_CHANNEL_ID },
  tempvoice: { label: 'روم "أنشئ روم" الصوتي', types: [ChannelType.GuildVoice], hint: 'روم صوتي',   env: cfg.tempVoice },
  ticketpanel: { label: 'روم رسالة فتح التذاكر', types: TXT,              hint: 'روم نصي',     env: process.env.TICKET_PANEL_CHANNEL_ID },
  ticket:    { label: 'كاتيجوري التذاكر',   types: [ChannelType.GuildCategory], hint: 'كاتيجوري',  env: cfg.ticketCategory },
};
const ROLE_SETTINGS = {
  member:  { label: 'رتبة العضو التلقائية', role: true, env: cfg.memberRole },
  bot:     { label: 'رتبة البوتات التلقائية', role: true, env: cfg.botRole },
  support: { label: 'رتبة الدعم (التذاكر)',  role: true, env: cfg.supportRole },
};
const ALL_SETTINGS = { ...CHANNEL_SETTINGS, ...ROLE_SETTINGS };

let savedSettings = {};
try { savedSettings = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { savedSettings = {}; }
// الملف القديم كان مسطّح { key: id } لسيرفر واحد، نحفظه كـ _legacy وينطبق على السيرفر اللي فيه هالرومات
if (Object.values(savedSettings).some((v) => typeof v !== 'object')) savedSettings = { _legacy: savedSettings };

// يرجع ايدي الروم/الرتبة المحدد لهذا السيرفر (أو undefined)
function gset(guild, key) {
  if (!guild) return undefined;
  const has = (id) => !!id && (guild.channels.cache.has(id) || guild.roles.cache.has(id));
  const own = savedSettings[guild.id]?.[key];
  if (own) return own;
  const legacy = savedSettings._legacy?.[key];
  if (has(legacy)) return legacy;
  const envId = ALL_SETTINGS[key]?.env;
  if (has(envId)) return envId;
  return undefined;
}

// رتب دعم التذاكر (محفوظة ايديات مفصولة بفاصلة)
function supportRoles(guild) {
  return String(gset(guild, 'support') || '').split(',').filter((id) => guild.roles.cache.has(id));
}

function saveSetting(guildId, key, id) {
  (savedSettings[guildId] ||= {})[key] = id;
  try {
    fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(savedSettings, null, 2));
    fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
  } catch (err) { console.error('settings save error:', err.message); }
}

// لما البوت ينضاف لسيرفر جديد: رسالة تعريف بسيطة
client.on(Events.GuildCreate, async (guild) => {
  console.log(`➕ انضاف لسيرفر: ${guild.name} (${guild.id})`);
  const ch = guild.systemChannel;
  if (!ch || !ch.permissionsFor(guild.members.me)?.has('SendMessages')) return;
  ch.send('👋 هلا! للأدمن: استخدم `/setup` لتحديد الرومات و`/setrole` للرتب، و`/channels` تشوف الإعدادات الحالية، و`/automod setup` إذا تريد تفعّل قواعد AutoMod.').catch(() => {});
});

/* ===================== أوامر السلاش (/) ===================== */

const P = PermissionFlagsBits;
const UNITS = { m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };

const reasonOpt = (o) => o.setName('reason').setDescription('السبب');
const userOpt = (o) => o.setName('user').setDescription('العضو').setRequired(true);

const timeoutCmd = (name, desc) =>
  new SlashCommandBuilder().setName(name).setDescription(desc)
    .setDefaultMemberPermissions(P.ModerateMembers).setDMPermission(false)
    .addUserOption(userOpt)
    .addIntegerOption((o) => o.setName('duration').setDescription('المدة').setMinValue(1).setRequired(true))
    .addStringOption((o) =>
      o.setName('unit').setDescription('وحدة المدة (الافتراضي دقيقة)')
        .addChoices({ name: 'دقيقة', value: 'm' }, { name: 'ساعة', value: 'h' }, { name: 'يوم', value: 'd' }))
    .addStringOption(reasonOpt);

const untimeoutCmd = (name, desc) =>
  new SlashCommandBuilder().setName(name).setDescription(desc)
    .setDefaultMemberPermissions(P.ModerateMembers).setDMPermission(false)
    .addUserOption(userOpt).addStringOption(reasonOpt);

const channelOpt = (o) =>
  o.setName('channel').setDescription('الروم (الافتراضي الروم الحالي)').addChannelTypes(ChannelType.GuildText);

const lockCmd = (name, desc) =>
  new SlashCommandBuilder().setName(name).setDescription(desc)
    .setDefaultMemberPermissions(P.ManageChannels).setDMPermission(false)
    .addChannelOption(channelOpt).addStringOption(reasonOpt);

/* ===================== إضافات: إمبد / ردود / خط / تفاعل / رتب / تقديم / قوانين / كروت / أوامر إدارة ===================== */

// مكتبة الصور اختيارية: إذا مو منصبة البوت يشتغل عادي بس بدون كروت الصور
// للتنصيب: npm i @napi-rs/canvas
let XCanvas = null;
try { XCanvas = require('@napi-rs/canvas'); } catch { console.log('ℹ️ @napi-rs/canvas مو منصبة: كرت الترحيب والرانك يشتغلون بدون صورة (npm i @napi-rs/canvas)'); }
// خط عربي اختياري: حط ملفات .ttf أو .otf بمجلد اسمه fonts جنب index.js
if (XCanvas?.GlobalFonts) {
  try {
    const fd = path.join(__dirname, 'fonts');
    if (fs.existsSync(fd)) for (const f of fs.readdirSync(fd)) if (/\.(ttf|otf)$/i.test(f)) XCanvas.GlobalFonts.registerFromPath(path.join(fd, f), 'XFont');
  } catch (e) { console.error('fonts:', e.message); }
}
const xFont = (px, bold) => `${bold ? 'bold ' : ''}${Math.round(px)}px XFont, sans-serif`;

const XDEF = {
  autoReplies: [],   // [{ t, r, exact }]
  autoLines: {},     // { channelId: 'نص أو رابط صورة' }
  autoReacts: {},    // { channelId: ['😀', '<:name:id>'] }
  selfRoles: [],     // [{ id, label, emoji }]
  apply: {
    channel: '', role: '', staff: '', open: true, pending: {},
    questions: ['ليش تبي تنضم للفريق؟', 'كم عمرك؟', 'عندك خبرة سابقة؟'],
  },
  rules: { title: '📜 قوانين السيرفر', text: '', color: 'e8590c', channelId: '', messageId: '' },
  card: {
    on: true, avatar: true, x: 50, y: 40, size: 48, ring: true, ringColor: 'e8590c',
    name: true, nameX: 50, nameY: 75, nameSize: 9, nameColor: 'ffffff',
    text: '', textX: 40, textY: 50, textSize: 10, textColor: 'ffffff',
  },
};
const XS = makeStore(path.join(__dirname, 'extras.json'), XDEF, (p) => p);
const xGet = XS.get;
const xSave = (g, patch) => XS.save(typeof g === 'string' ? g : g.id, patch);
const xSect = (g, k) => ({ ...XDEF[k], ...(xGet(g)[k] || {}) });
const xPut = (g, k, patch) => xSave(g, { [k]: { ...xSect(g, k), ...patch } });

// مطابقة مرنة للرد التلقائي: تتجاهل الحركات والتطويل والهمزات وتكرار الحرف (هلااا = هلا)
const xLoose = (s) => String(s).toLowerCase()
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/(.)\1{2,}/gu, '$1').trim();
const xFail = (i, t) => i.reply({ content: `❌ ${t}`, ephemeral: true });
const xOk = (i, t) => i.reply({ content: `✅ ${t}`, ephemeral: true });
const xNeed = (i, perm) => (i.memberPermissions?.has(perm) ? null : xFail(i, 'ما عندك صلاحية لهذا الأمر.'));
const xHex = (s) => (/^#?[0-9a-f]{6}$/i.test(String(s || '').trim()) ? parseInt(String(s).trim().replace('#', ''), 16) : null);
const xUrl = (s) => /^https?:\/\/\S+$/i.test(String(s || '').trim());
const xEmoji = (s) => { const m = String(s).match(/^<a?:\w+:(\d+)>$/); return m ? m[1] : s; };
const xEmojiOk = (s) => /^<a?:\w+:\d+>$/.test(s) || /\p{Extended_Pictographic}/u.test(s);
const xInput = (id, label, style, o = {}) => {
  const t = new TextInputBuilder().setCustomId(id).setLabel(String(label).slice(0, 45)).setStyle(style).setRequired(!!o.required);
  if (o.max) t.setMaxLength(o.max);
  if (o.min) t.setMinLength(o.min);
  if (o.value) t.setValue(String(o.value).slice(0, o.max || 4000));
  if (o.placeholder) t.setPlaceholder(String(o.placeholder).slice(0, 100));
  return new ActionRowBuilder().addComponents(t);
};

/* ---------- تعريف الأوامر ---------- */
const xChanOpt = (o) => o.setName('channel').setDescription('الروم (الافتراضي الروم الحالي)').addChannelTypes(...TXT);

const X_COMMANDS = [
  new SlashCommandBuilder().setName('embed').setDescription('منشئ الإمبد: ارسل رسالة إمبد منسقة')
    .setDefaultMemberPermissions(P.ManageMessages).setDMPermission(false)
    .addChannelOption(xChanOpt),

  new SlashCommandBuilder().setName('autoreply').setDescription('الرد التلقائي (للأدمن)')
    .setDefaultMemberPermissions(P.ManageGuild).setDMPermission(false)
    .addSubcommand((c) => c.setName('add').setDescription('إضافة رد تلقائي')
      .addStringOption((o) => o.setName('trigger').setDescription('الكلمة اللي ينرد عليها').setRequired(true).setMaxLength(100))
      .addStringOption((o) => o.setName('reply').setDescription('الرد (تكدر تستخدم {user} {name} {server})').setRequired(true).setMaxLength(1500))
      .addBooleanOption((o) => o.setName('exact').setDescription('الرسالة لازم تطابق الكلمة بالضبط (الافتراضي: يكفي تحتويها)')))
    .addSubcommand((c) => c.setName('remove').setDescription('حذف رد')
      .addIntegerOption((o) => o.setName('number').setDescription('رقم الرد من /autoreply list').setRequired(true).setMinValue(1)))
    .addSubcommand((c) => c.setName('list').setDescription('عرض الردود')),

  new SlashCommandBuilder().setName('autoline').setDescription('الخط التلقائي بعد كل رسالة (للأدمن)')
    .setDefaultMemberPermissions(P.ManageGuild).setDMPermission(false)
    .addSubcommand((c) => c.setName('add').setDescription('تفعيل الخط بروم')
      .addChannelOption((o) => o.setName('channel').setDescription('الروم').setRequired(true).addChannelTypes(...TXT))
      .addStringOption((o) => o.setName('line').setDescription('رابط صورة الخط أو نص (الافتراضي خط نصي)').setMaxLength(500)))
    .addSubcommand((c) => c.setName('remove').setDescription('إيقاف الخط بروم')
      .addChannelOption((o) => o.setName('channel').setDescription('الروم').setRequired(true).addChannelTypes(...TXT)))
    .addSubcommand((c) => c.setName('list').setDescription('عرض الرومات اللي فيها خط')),

  new SlashCommandBuilder().setName('autoreact').setDescription('التفاعل التلقائي على رسائل روم (للأدمن)')
    .setDefaultMemberPermissions(P.ManageGuild).setDMPermission(false)
    .addSubcommand((c) => c.setName('add').setDescription('إضافة تفاعل لروم (حد أقصى 3 لكل روم)')
      .addChannelOption((o) => o.setName('channel').setDescription('الروم').setRequired(true).addChannelTypes(...TXT))
      .addStringOption((o) => o.setName('emoji').setDescription('الإيموجي (عادي أو من السيرفر)').setRequired(true).setMaxLength(60)))
    .addSubcommand((c) => c.setName('remove').setDescription('حذف تفاعل (بدون إيموجي = حذف كل تفاعلات الروم)')
      .addChannelOption((o) => o.setName('channel').setDescription('الروم').setRequired(true).addChannelTypes(...TXT))
      .addStringOption((o) => o.setName('emoji').setDescription('الإيموجي').setMaxLength(60)))
    .addSubcommand((c) => c.setName('list').setDescription('عرض التفاعلات التلقائية')),

  new SlashCommandBuilder().setName('selfrole').setDescription('الرتب ذاتية الأخذ (للأدمن)')
    .setDefaultMemberPermissions(P.ManageRoles).setDMPermission(false)
    .addSubcommand((c) => c.setName('add').setDescription('إضافة رتبة للقائمة')
      .addRoleOption((o) => o.setName('role').setDescription('الرتبة').setRequired(true))
      .addStringOption((o) => o.setName('label').setDescription('اسم الزر (الافتراضي اسم الرتبة)').setMaxLength(60))
      .addStringOption((o) => o.setName('emoji').setDescription('إيموجي الزر').setMaxLength(60)))
    .addSubcommand((c) => c.setName('remove').setDescription('حذف رتبة من القائمة')
      .addRoleOption((o) => o.setName('role').setDescription('الرتبة').setRequired(true)))
    .addSubcommand((c) => c.setName('list').setDescription('عرض الرتب المتاحة'))
    .addSubcommand((c) => c.setName('panel').setDescription('إرسال لوحة الرتب (أزرار)')
      .addChannelOption(xChanOpt)
      .addStringOption((o) => o.setName('title').setDescription('عنوان اللوحة').setMaxLength(200))
      .addStringOption((o) => o.setName('description').setDescription('وصف اللوحة').setMaxLength(1500))),

  new SlashCommandBuilder().setName('apply').setDescription('نظام التقديم (للأدمن)')
    .setDefaultMemberPermissions(P.ManageGuild).setDMPermission(false)
    .addSubcommand((c) => c.setName('setup').setDescription('تحديد روم استقبال الطلبات والرتب')
      .addChannelOption((o) => o.setName('review_channel').setDescription('الروم اللي توصل له الطلبات').setRequired(true).addChannelTypes(...TXT))
      .addRoleOption((o) => o.setName('accept_role').setDescription('رتبة تنعطى للمقبول'))
      .addRoleOption((o) => o.setName('staff_role').setDescription('رتبة المسؤولين عن القبول والرفض (غير الأدمن)')))
    .addSubcommand((c) => c.setName('questions').setDescription('تحديد أسئلة التقديم (حتى 5)')
      .addStringOption((o) => o.setName('q1').setDescription('السؤال 1').setRequired(true).setMaxLength(45))
      .addStringOption((o) => o.setName('q2').setDescription('السؤال 2').setMaxLength(45))
      .addStringOption((o) => o.setName('q3').setDescription('السؤال 3').setMaxLength(45))
      .addStringOption((o) => o.setName('q4').setDescription('السؤال 4').setMaxLength(45))
      .addStringOption((o) => o.setName('q5').setDescription('السؤال 5').setMaxLength(45)))
    .addSubcommand((c) => c.setName('panel').setDescription('إرسال رسالة التقديم (زر)')
      .addChannelOption(xChanOpt)
      .addStringOption((o) => o.setName('title').setDescription('العنوان').setMaxLength(200))
      .addStringOption((o) => o.setName('description').setDescription('الوصف').setMaxLength(1500)))
    .addSubcommand((c) => c.setName('status').setDescription('فتح أو قفل التقديم')
      .addBooleanOption((o) => o.setName('open').setDescription('true = مفتوح، false = مقفل').setRequired(true))),

  new SlashCommandBuilder().setName('rules').setDescription('كتابة وإرسال رسالة القوانين (للأدمن)')
    .setDefaultMemberPermissions(P.ManageGuild).setDMPermission(false)
    .addChannelOption(xChanOpt),

  new SlashCommandBuilder().setName('welcomecard').setDescription('كرت الترحيب بصورة العضو (للأدمن)')
    .setDefaultMemberPermissions(P.ManageGuild).setDMPermission(false)
    .addSubcommand((c) => c.setName('set').setDescription('تشغيل أو ضبط الكرت')
      .addBooleanOption((o) => o.setName('enabled').setDescription('تشغيل الكرت'))
      .addStringOption((o) => o.setName('position').setDescription('مكان الصورة الدائرية').addChoices(
        { name: 'يمين', value: 'right' }, { name: 'وسط', value: 'center' }, { name: 'يسار', value: 'left' }))
      .addIntegerOption((o) => o.setName('x').setDescription('الموقع الأفقي % (0 يسار - 100 يمين)').setMinValue(0).setMaxValue(100))
      .addIntegerOption((o) => o.setName('y').setDescription('الموقع العمودي % (0 فوق - 100 تحت)').setMinValue(0).setMaxValue(100))
      .addIntegerOption((o) => o.setName('size').setDescription('حجم الصورة الدائرية % من طول الصورة').setMinValue(10).setMaxValue(90))
      .addBooleanOption((o) => o.setName('name').setDescription('كتابة اسم العضو تحت الصورة')))
    .addSubcommand((c) => c.setName('preview').setDescription('معاينة الكرت عليك')),

  new SlashCommandBuilder().setName('hide').setDescription('إخفاء روم عن الجميع')
    .setDefaultMemberPermissions(P.ManageChannels).setDMPermission(false)
    .addChannelOption((o) => o.setName('channel').setDescription('الروم (الافتراضي الروم الحالي)')),
  new SlashCommandBuilder().setName('unhide').setDescription('إظهار روم انخفى')
    .setDefaultMemberPermissions(P.ManageChannels).setDMPermission(false)
    .addChannelOption((o) => o.setName('channel').setDescription('الروم (الافتراضي الروم الحالي)')),
  new SlashCommandBuilder().setName('move').setDescription('نقل عضو لروم صوتي')
    .setDefaultMemberPermissions(P.MoveMembers).setDMPermission(false)
    .addUserOption((o) => o.setName('user').setDescription('العضو (لازم يكون بروم صوتي)').setRequired(true))
    .addChannelOption((o) => o.setName('channel').setDescription('الروم الصوتي الجديد').setRequired(true)
      .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)),
  new SlashCommandBuilder().setName('setnick').setDescription('تغيير اسم عضو بالسيرفر')
    .setDefaultMemberPermissions(P.ManageNicknames).setDMPermission(false)
    .addUserOption((o) => o.setName('user').setDescription('العضو').setRequired(true))
    .addStringOption((o) => o.setName('nickname').setDescription('الاسم الجديد (فاضي = رجوع للاسم الأصلي)').setMaxLength(32)),
  new SlashCommandBuilder().setName('rank').setDescription('كرت الرانك والليفل').setDMPermission(false)
    .addUserOption((o) => o.setName('user').setDescription('العضو (إذا فارغ تشوف رانكك)')),
  new SlashCommandBuilder().setName('setxp').setDescription('تحديد XP عضو بالضبط (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addUserOption((o) => o.setName('user').setDescription('العضو').setRequired(true))
    .addIntegerOption((o) => o.setName('amount').setDescription('عدد الـ XP الجديد').setMinValue(0).setMaxValue(10000000).setRequired(true)),
];
const X_NAMES = new Set(X_COMMANDS.map((c) => c.name));

/* ---------- كروت الصور (Canvas) ---------- */
function xRound(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
async function xAvatar(user) {
  const url = user.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`avatar ${res.status}`);
  return XCanvas.loadImage(Buffer.from(await res.arrayBuffer()));
}
function xCircle(ctx, img, cx, cy, r, ring, color = '#e8590c') {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r + ring, 0, Math.PI * 2);
  if (ring) { ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 24; ctx.fill(); }
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
  ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
}

// كرت الترحيب: يرجع Buffer (PNG) أو null إذا الميزة مطفية / المكتبة مو موجودة
async function xWelcomeCard(member, wimg, force = false) {
  if (!XCanvas) return null;
  const c = xSect(member.guild, 'card');
  if (!c.on && !force) return null;

  let bg = null;
  if (wimg) { try { bg = await XCanvas.loadImage(wimg.file); } catch { bg = null; } }
  const W = bg ? Math.min(bg.width, 1200) : 1000;
  const H = bg ? Math.round(W * bg.height / bg.width) : 400;
  const canvas = XCanvas.createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  else {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#14141f'); g.addColorStop(1, '#4a1d06');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  const R = (H * c.size / 100) / 2;
  const cx = W * c.x / 100, cy = H * c.y / 100;
  if (c.avatar !== false) xCircle(ctx, await xAvatar(member.user), cx, cy, R, c.ring ? Math.max(4, R * 0.05) : 0, `#${c.ringColor}`);

  const label = (t, x, y, size, color) => {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = xFont(H * size / 100, true);
    ctx.lineWidth = 6; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.fillStyle = `#${color}`;
    ctx.strokeText(t, W * x / 100, H * y / 100, W * 0.9);
    ctx.fillText(t, W * x / 100, H * y / 100, W * 0.9);
  };
  if (c.name) label(String(member.displayName || member.user.username).slice(0, 24), c.nameX, c.nameY, c.nameSize, c.nameColor);
  if (c.text) label(c.text.replace(/\{name\}/g, member.displayName || member.user.username).replace(/\{server\}/g, member.guild.name).replace(/\{count\}/g, member.guild.memberCount), c.textX, c.textY, c.textSize, c.textColor);
  return canvas.toBuffer('image/png');
}

// كرت الرانك
async function xRankCard(guild, user, member) {
  const u = levelsData[guild.id]?.[user.id] || { xp: 0, msgs: 0, voice: 0 };
  const { level, current, need } = levelFromXp(u.xp);
  const { rank } = getRank(guild.id, user.id);
  const W = 900, H = 280;
  const canvas = XCanvas.createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#14141f'); g.addColorStop(1, '#2b1608');
  ctx.fillStyle = g; xRound(ctx, 0, 0, W, H, 28); ctx.fill();
  ctx.fillStyle = '#e8590c'; ctx.fillRect(0, H - 6, W, 6);

  xCircle(ctx, await xAvatar(user), 140, H / 2 - 6, 85, 5);

  const name = String(member?.displayName || user.username).slice(0, 26);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff'; ctx.font = xFont(40, true);
  ctx.fillText(name, 270, 95, 380);
  ctx.fillStyle = '#b8b8c4'; ctx.font = xFont(24, false);
  ctx.fillText(`RANK ${u.xp ? '#' + rank : '-'}   •   ${u.xp} XP`, 270, 135);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#b8b8c4'; ctx.font = xFont(22, false); ctx.fillText('LEVEL', W - 40, 50);
  ctx.fillStyle = '#e8590c'; ctx.font = xFont(60, true); ctx.fillText(String(level), W - 40, 110);

  const bx = 270, by = 165, bw = W - 270 - 40, bh = 36;
  ctx.fillStyle = '#33333f'; xRound(ctx, bx, by, bw, bh, 18); ctx.fill();
  const fw = Math.max(bh, bw * Math.min(1, current / need));
  const bg2 = ctx.createLinearGradient(bx, 0, bx + bw, 0);
  bg2.addColorStop(0, '#e8590c'); bg2.addColorStop(1, '#ffb347');
  ctx.fillStyle = bg2; xRound(ctx, bx, by, fw, bh, 18); ctx.fill();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffffff'; ctx.font = xFont(20, true);
  ctx.fillText(`${current} / ${need} XP`, bx + bw / 2, by + bh / 2 + 1);

  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.fillStyle = '#9a9aa8'; ctx.font = xFont(22, false);
  ctx.fillText(`Messages: ${u.msgs || 0}    •    Voice: ${Math.floor((u.voice || 0) / 60)}h ${(u.voice || 0) % 60}m`, bx, 245);
  return canvas.toBuffer('image/png');
}

/* ---------- رد تلقائي + خط + تفاعل (على كل رسالة) ---------- */
const xReplyCool = new Map();
client.on(Events.MessageCreate, async (msg) => {
  try {
    if (!msg.guild || msg.author.bot || msg.system || msg.webhookId) return;
    const c = xGet(msg.guild);

    const reacts = c.autoReacts[msg.channelId];
    if (reacts?.length) for (const em of reacts) await msg.react(xEmoji(em)).catch(() => {});

    if (c.autoReplies.length && msg.content) {
      const text = msg.content.trim().toLowerCase();
      const loose = xLoose(text);
      const hit = c.autoReplies.find((r) => (r.exact ? text === r.t.toLowerCase() : loose.includes(xLoose(r.t) || r.t.toLowerCase())));
      if (hit) {
        const key = `${msg.channelId}:${hit.t}`, now = Date.now();
        if (now - (xReplyCool.get(key) || 0) > 5000) {
          if (xReplyCool.size > 500) xReplyCool.clear();
          xReplyCool.set(key, now);
          msg.reply({
            content: fillMsg(hit.r, { user: `${msg.author}`, name: msg.member?.displayName || msg.author.username, server: msg.guild.name }),
            allowedMentions: { parse: [], repliedUser: false },
          }).catch(() => {});
        }
      }
    }

    const line = c.autoLines[msg.channelId];
    if (line) await msg.channel.send({ content: line, allowedMentions: { parse: [] } }).catch(() => {});
  } catch (e) { console.error('auto msg:', e.message); }
});

/* ---------- الرتب ذاتية الأخذ ---------- */
const X_RISKY = P.Administrator | P.ManageGuild | P.ManageRoles | P.ManageChannels | P.ManageMessages | P.ManageWebhooks
  | P.BanMembers | P.KickMembers | P.ModerateMembers | P.MentionEveryone | P.ManageNicknames | P.MoveMembers | P.MuteMembers | P.DeafenMembers;

async function xSelfRoleClick(i) {
  const id = i.customId.slice(3);
  const entry = xGet(i.guild).selfRoles.find((r) => r.id === id);
  const role = i.guild.roles.cache.get(id);
  if (!entry || !role) return xFail(i, 'هذي الرتبة ما عادت متاحة.');
  if (role.position >= i.guild.members.me.roles.highest.position) return xFail(i, 'ما أكدر أعطي هالرتبة (رتبتها أعلى مني).');
  const m = await i.guild.members.fetch(i.user.id);
  if (m.roles.cache.has(id)) { await m.roles.remove(role, 'رتبة ذاتية'); return xOk(i, `تم سحب رتبة **${role.name}** منك.`); }
  await m.roles.add(role, 'رتبة ذاتية');
  return xOk(i, `تم إعطاؤك رتبة **${role.name}**.`);
}

/* ---------- التقديم ---------- */
async function xApplyOpen(i) {
  const a = xSect(i.guild, 'apply');
  if (!a.open) return xFail(i, 'التقديم مقفل حالياً.');
  const rev = a.channel && i.guild.channels.cache.get(a.channel);
  if (!rev || !a.questions.length) return xFail(i, 'نظام التقديم مو مجهز بعد، كلم الإدارة.');
  const pend = a.pending[i.user.id];
  if (pend) {
    const still = await rev.messages.fetch(pend).catch(() => null);
    if (still) return xFail(i, 'عندك طلب قيد المراجعة، انتظر الرد.');
    const p = { ...a.pending }; delete p[i.user.id]; xPut(i.guild, 'apply', { pending: p });
  }
  const modal = new ModalBuilder().setCustomId('ap_modal').setTitle('نموذج التقديم')
    .addComponents(...a.questions.slice(0, 5).map((q, n) => xInput(`q${n}`, q, TextInputStyle.Paragraph, { required: true, max: 1000 })));
  return i.showModal(modal);
}

async function xApplySubmit(i) {
  const a = xSect(i.guild, 'apply');
  const rev = a.channel && i.guild.channels.cache.get(a.channel);
  if (!a.open || !rev) return xFail(i, 'التقديم مقفل أو مو مجهز.');
  const e = new EmbedBuilder().setColor(C.blue).setTitle('📝 طلب تقديم جديد').setThumbnail(i.user.displayAvatarURL()).setTimestamp()
    .setDescription(`**المتقدم:** ${i.user} (${i.user.tag})`);
  a.questions.slice(0, 5).forEach((q, n) => {
    e.addFields({ name: q.slice(0, 256), value: (i.fields.getTextInputValue(`q${n}`) || '—').slice(0, 1024) });
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ap_acc:${i.user.id}`).setLabel('قبول').setEmoji('✅').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`ap_rej:${i.user.id}`).setLabel('رفض').setEmoji('❌').setStyle(ButtonStyle.Danger),
  );
  const sent = await rev.send({ content: a.staff ? `<@&${a.staff}>` : undefined, embeds: [e], components: [row], allowedMentions: { roles: a.staff ? [a.staff] : [] } });
  xPut(i.guild, 'apply', { pending: { ...a.pending, [i.user.id]: sent.id } });
  return xOk(i, 'تم إرسال طلبك للإدارة، انتظر الرد.');
}

async function xApplyDecide(i) {
  const a = xSect(i.guild, 'apply');
  const isStaff = i.memberPermissions?.has(P.Administrator) || i.memberPermissions?.has(P.ManageRoles)
    || (a.staff && i.member?.roles?.cache?.has(a.staff));
  if (!isStaff) return xFail(i, 'هذا الزر للمسؤولين فقط.');
  const [kind, userId] = i.customId.split(':');
  const accept = kind === 'ap_acc';
  const m = await i.guild.members.fetch(userId).catch(() => null);
  let note = '';
  if (accept && a.role) {
    const role = i.guild.roles.cache.get(a.role);
    if (m && role && role.position < i.guild.members.me.roles.highest.position) await m.roles.add(role, 'قبول تقديم').catch(() => { note = ' (ما قدرت أعطيه الرتبة)'; });
    else note = ' (ما قدرت أعطيه الرتبة)';
  }
  if (!m) note += ' (العضو طالع من السيرفر)';
  const p = { ...a.pending }; delete p[userId]; xPut(i.guild, 'apply', { pending: p });

  const base = i.message.embeds[0] ? EmbedBuilder.from(i.message.embeds[0]) : new EmbedBuilder();
  base.setColor(accept ? C.green : C.red).setFooter({ text: `${accept ? '✅ انقبل' : '❌ انرفض'} بواسطة ${i.user.tag}` });
  await i.update({ embeds: [base], components: [] });
  if (m) m.send(accept ? `✅ تم قبول طلبك بسيرفر **${i.guild.name}**، مبروك!` : `❌ للأسف تم رفض طلبك بسيرفر **${i.guild.name}**.`).catch(() => {});
  if (note) i.followUp({ content: `ℹ️${note}`, ephemeral: true }).catch(() => {});
}

/* ---------- الأوامر ---------- */
async function xSlash(i) {
  const g = i.guild;
  const name = i.commandName;
  const sub = i.options.getSubcommand(false);
  const shown = (arr, f) => arr.map(f).join('\n').slice(0, 3900) || '—';

  switch (name) {
    case 'embed': {
      if (xNeed(i, P.ManageMessages)) return;
      const ch = i.options.getChannel('channel') || i.channel;
      if (!ch.permissionsFor(g.members.me)?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) return xFail(i, 'البوت ما عنده صلاحية الإرسال بهذا الروم.');
      return i.showModal(new ModalBuilder().setCustomId(`eb:${ch.id}`).setTitle('منشئ الإمبد').addComponents(
        xInput('title', 'العنوان', TextInputStyle.Short, { max: 256 }),
        xInput('desc', 'الوصف', TextInputStyle.Paragraph, { max: 4000 }),
        xInput('color', 'اللون (HEX مثل e8590c)', TextInputStyle.Short, { max: 7 }),
        xInput('image', 'رابط صورة (اختياري)', TextInputStyle.Short, { max: 500 }),
        xInput('footer', 'نص أسفل الإمبد (اختياري)', TextInputStyle.Short, { max: 200 }),
      ));
    }

    case 'autoreply': {
      if (xNeed(i, P.ManageGuild)) return;
      const list = [...xGet(g).autoReplies];
      if (sub === 'add') {
        const t = i.options.getString('trigger', true).trim(), r = i.options.getString('reply', true).trim();
        const exact = !!i.options.getBoolean('exact');
        const at = list.findIndex((x) => x.t.toLowerCase() === t.toLowerCase());
        if (at < 0 && list.length >= 50) return xFail(i, 'وصلت الحد الأقصى (50 رد).');
        if (at >= 0) list[at] = { t, r, exact }; else list.push({ t, r, exact });
        xSave(g, { autoReplies: list });
        return xOk(i, `تم حفظ الرد على **${t}**.`);
      }
      if (sub === 'remove') {
        const n = i.options.getInteger('number', true);
        if (n > list.length) return xFail(i, 'ما في رد بهذا الرقم.');
        const [gone] = list.splice(n - 1, 1);
        xSave(g, { autoReplies: list });
        return xOk(i, `تم حذف الرد على **${gone.t}**.`);
      }
      return i.reply({ ephemeral: true, embeds: [new EmbedBuilder().setColor(C.blue).setTitle('💬 الردود التلقائية')
        .setDescription(shown(list, (r, n) => `**${n + 1}.** \`${r.t}\` ${r.exact ? '(مطابق)' : '(يحتوي)'} ← ${r.r.slice(0, 80)}`))] });
    }

    case 'autoline': {
      if (xNeed(i, P.ManageGuild)) return;
      const lines = { ...xGet(g).autoLines };
      if (sub === 'list') return i.reply({ ephemeral: true, embeds: [new EmbedBuilder().setColor(C.blue).setTitle('➖ الخط التلقائي')
        .setDescription(shown(Object.entries(lines), ([id, l]) => `<#${id}> ← ${xUrl(l) ? 'صورة' : l.slice(0, 40)}`))] });
      const ch = i.options.getChannel('channel', true);
      if (sub === 'remove') { delete lines[ch.id]; xSave(g, { autoLines: lines }); return xOk(i, `تم إيقاف الخط بـ ${ch}.`); }
      if (!ch.permissionsFor(g.members.me)?.has(['ViewChannel', 'SendMessages'])) return xFail(i, 'البوت ما عنده صلاحية الإرسال بهذا الروم.');
      lines[ch.id] = (i.options.getString('line') || '').trim() || '━━━━━━━━━━━━━━━━━━━━';
      xSave(g, { autoLines: lines });
      return xOk(i, `تم تفعيل الخط بـ ${ch}.`);
    }

    case 'autoreact': {
      if (xNeed(i, P.ManageGuild)) return;
      const reacts = { ...xGet(g).autoReacts };
      if (sub === 'list') return i.reply({ ephemeral: true, embeds: [new EmbedBuilder().setColor(C.blue).setTitle('😀 التفاعل التلقائي')
        .setDescription(shown(Object.entries(reacts), ([id, l]) => `<#${id}> ← ${l.join(' ')}`))] });
      const ch = i.options.getChannel('channel', true);
      const em = (i.options.getString('emoji') || '').trim();
      if (sub === 'remove') {
        if (!em) delete reacts[ch.id];
        else { reacts[ch.id] = (reacts[ch.id] || []).filter((x) => x !== em); if (!reacts[ch.id].length) delete reacts[ch.id]; }
        xSave(g, { autoReacts: reacts });
        return xOk(i, 'تم الحذف.');
      }
      if (!xEmojiOk(em)) return xFail(i, 'الإيموجي مو صحيح.');
      const cm = em.match(/^<a?:\w+:(\d+)>$/);
      if (cm && !client.emojis.cache.has(cm[1])) return xFail(i, 'هذا الإيموجي مو من سيرفر أكدر أستخدمه.');
      const cur = reacts[ch.id] || [];
      if (cur.includes(em)) return xFail(i, 'مضاف من قبل.');
      if (cur.length >= 3) return xFail(i, 'الحد الأقصى 3 تفاعلات لكل روم.');
      reacts[ch.id] = [...cur, em];
      xSave(g, { autoReacts: reacts });
      return xOk(i, `تم تفعيل ${em} بـ ${ch}.`);
    }

    case 'selfrole': {
      if (xNeed(i, P.ManageRoles)) return;
      const list = [...xGet(g).selfRoles];
      if (sub === 'add') {
        const role = i.options.getRole('role', true);
        if (role.id === g.id || role.managed) return xFail(i, 'هذي الرتبة ما تنفع.');
        if (role.position >= g.members.me.roles.highest.position) return xFail(i, 'رتبة البوت لازم تكون أعلى من هالرتبة.');
        if (role.permissions.any(X_RISKY)) return xFail(i, 'هذي الرتبة فيها صلاحيات إدارية خطيرة، ما أسمح أحطها رتبة ذاتية.');
        const emoji = (i.options.getString('emoji') || '').trim();
        if (emoji && !xEmojiOk(emoji)) return xFail(i, 'الإيموجي مو صحيح.');
        const entry = { id: role.id, label: (i.options.getString('label') || role.name).slice(0, 60), emoji };
        const at = list.findIndex((r) => r.id === role.id);
        if (at < 0 && list.length >= 25) return xFail(i, 'الحد الأقصى 25 رتبة.');
        if (at >= 0) list[at] = entry; else list.push(entry);
        xSave(g, { selfRoles: list });
        return xOk(i, `تمت إضافة ${role} للقائمة. استخدم \`/selfrole panel\` لإرسال اللوحة.`);
      }
      if (sub === 'remove') {
        const role = i.options.getRole('role', true);
        xSave(g, { selfRoles: list.filter((r) => r.id !== role.id) });
        return xOk(i, `تم حذف ${role} من القائمة (حدّث اللوحة بـ \`/selfrole panel\`).`);
      }
      if (sub === 'list') return i.reply({ ephemeral: true, embeds: [new EmbedBuilder().setColor(C.blue).setTitle('🎭 الرتب ذاتية الأخذ')
        .setDescription(shown(list, (r) => `${r.emoji || '•'} <@&${r.id}> — ${r.label}`))] });
      if (!list.length) return xFail(i, 'ضيف رتب أول بـ `/selfrole add`.');
      const ch = i.options.getChannel('channel') || i.channel;
      if (!ch.permissionsFor(g.members.me)?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) return xFail(i, 'البوت ما عنده صلاحية الإرسال بهذا الروم.');
      const e = new EmbedBuilder().setColor(C.blue)
        .setTitle(i.options.getString('title') || '🎭 اختر رتبك')
        .setDescription(`${i.options.getString('description') || 'اضغط على الزر لأخذ الرتبة، واضغط مرة ثانية لسحبها.'}\n\n${list.map((r) => `${r.emoji || '•'} <@&${r.id}>`).join('\n')}`);
      const rows = [];
      for (let n = 0; n < list.length; n += 5) {
        rows.push(new ActionRowBuilder().addComponents(list.slice(n, n + 5).map((r) => {
          const b = new ButtonBuilder().setCustomId(`sr:${r.id}`).setLabel(r.label).setStyle(ButtonStyle.Secondary);
          if (r.emoji) b.setEmoji(r.emoji);
          return b;
        })));
      }
      await ch.send({ embeds: [e], components: rows });
      return xOk(i, `تم إرسال اللوحة بـ ${ch}.`);
    }

    case 'apply': {
      if (xNeed(i, P.ManageGuild)) return;
      const a = xSect(g, 'apply');
      if (sub === 'setup') {
        const ch = i.options.getChannel('review_channel', true);
        if (!ch.permissionsFor(g.members.me)?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) return xFail(i, 'البوت ما عنده صلاحية الإرسال بهذا الروم.');
        const patch = { channel: ch.id };
        const role = i.options.getRole('accept_role'), staff = i.options.getRole('staff_role');
        if (role) patch.role = role.id;
        if (staff) patch.staff = staff.id;
        xPut(g, 'apply', patch);
        return xOk(i, `تم. الطلبات توصل لـ ${ch}${role ? `، ورتبة المقبول ${role}` : ''}${staff ? `، والمسؤولين ${staff}` : ''}.`);
      }
      if (sub === 'questions') {
        const qs = [1, 2, 3, 4, 5].map((n) => (i.options.getString(`q${n}`) || '').trim()).filter(Boolean);
        xPut(g, 'apply', { questions: qs });
        return xOk(i, `تم حفظ ${qs.length} سؤال.`);
      }
      if (sub === 'status') {
        const open = i.options.getBoolean('open', true);
        xPut(g, 'apply', { open });
        return xOk(i, open ? 'التقديم صار مفتوح.' : 'التقديم صار مقفل.');
      }
      if (!a.channel) return xFail(i, 'حدد روم الطلبات أول بـ `/apply setup`.');
      const ch = i.options.getChannel('channel') || i.channel;
      if (!ch.permissionsFor(g.members.me)?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) return xFail(i, 'البوت ما عنده صلاحية الإرسال بهذا الروم.');
      await ch.send({
        embeds: [new EmbedBuilder().setColor(C.blue).setTitle(i.options.getString('title') || '📝 التقديم')
          .setDescription(i.options.getString('description') || 'اضغط على الزر بالأسفل لتعبئة نموذج التقديم.')],
        components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ap_open').setLabel('قدّم الحين').setEmoji('📝').setStyle(ButtonStyle.Primary))],
      });
      return xOk(i, `تم إرسال رسالة التقديم بـ ${ch}.`);
    }

    case 'rules': {
      if (xNeed(i, P.ManageGuild)) return;
      const r = xSect(g, 'rules');
      const ch = i.options.getChannel('channel') || g.channels.cache.get(gset(g, 'rules')) || i.channel;
      if (!ch.permissionsFor(g.members.me)?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) return xFail(i, 'البوت ما عنده صلاحية الإرسال بهذا الروم.');
      return i.showModal(new ModalBuilder().setCustomId(`rules:${ch.id}`).setTitle('رسالة القوانين').addComponents(
        xInput('title', 'العنوان', TextInputStyle.Short, { required: true, max: 200, value: r.title }),
        xInput('text', 'القوانين', TextInputStyle.Paragraph, { required: true, max: 4000, value: r.text, placeholder: 'اكتب كل قانون بسطر' }),
        xInput('color', 'اللون (HEX)', TextInputStyle.Short, { max: 7, value: r.color }),
      ));
    }

    case 'welcomecard': {
      if (xNeed(i, P.ManageGuild)) return;
      if (!XCanvas) return xFail(i, 'مكتبة الصور مو منصبة بالبوت. نصّب `npm i @napi-rs/canvas` وأعد تشغيله.');
      if (sub === 'preview') {
        await i.deferReply({ ephemeral: true });
        const buf = await xWelcomeCard(i.member, welcomeImageOf(g), true);
        return i.editReply({ content: 'هذي المعاينة:', files: [new AttachmentBuilder(buf, { name: 'welcome-card.png' })] });
      }
      const patch = {};
      const en = i.options.getBoolean('enabled'), pos = i.options.getString('position');
      const x = i.options.getInteger('x'), y = i.options.getInteger('y'), size = i.options.getInteger('size'), nm = i.options.getBoolean('name');
      if (en !== null) patch.on = en;
      if (pos) patch.x = { right: 82, center: 50, left: 18 }[pos];
      if (x !== null) patch.x = x;
      if (y !== null) patch.y = y;
      if (size !== null) patch.size = size;
      if (nm !== null) patch.name = nm;
      const c = Object.keys(patch).length ? xPut(g, 'card', patch).card : xSect(g, 'card');
      return i.reply({ ephemeral: true, content: `🖼️ كرت الترحيب: **${c.on ? 'شغال' : 'مطفي'}**\nالموقع: x=${c.x}% y=${c.y}% | الحجم: ${c.size}% | الاسم: ${c.name ? 'نعم' : 'لا'}\nجرّب \`/welcomecard preview\` تشوف الشكل.` });
    }

    case 'hide':
    case 'unhide': {
      if (xNeed(i, P.ManageChannels)) return;
      const ch = i.options.getChannel('channel') || i.channel;
      if (!ch.permissionOverwrites) return xFail(i, 'هذا النوع من الرومات ما ينخفي.');
      const hiding = name === 'hide';
      await ch.permissionOverwrites.edit(g.roles.everyone, { ViewChannel: hiding ? false : null }, { reason: `${i.user.tag}` });
      sendLog(g, `🛠️ أمر المشرف — ${hiding ? 'إخفاء' : 'إظهار'} روم`, hiding ? C.red : C.green, `${ch} بواسطة ${i.user}`, [], i.user);
      return i.reply({ embeds: [new EmbedBuilder().setColor(hiding ? C.red : C.green).setTitle(hiding ? '🙈 تم إخفاء الروم' : '👁️ تم إظهار الروم').setDescription(`${ch}`)] });
    }

    case 'move': {
      if (xNeed(i, P.MoveMembers)) return;
      const dest = i.options.getChannel('channel', true);
      const m = await g.members.fetch(i.options.getUser('user', true).id).catch(() => null);
      if (!m) return xFail(i, 'ما لقيت العضو بالسيرفر.');
      if (!m.voice.channel) return xFail(i, 'العضو مو داخل روم صوتي.');
      if (!dest.permissionsFor(g.members.me)?.has(['ViewChannel', 'Connect', 'MoveMembers'])) return xFail(i, 'البوت ما عنده صلاحية النقل لهذا الروم.');
      const from = m.voice.channel;
      await m.voice.setChannel(dest, `${i.user.tag}`);
      sendLog(g, '🛠️ أمر المشرف — نقل عضو صوتي', C.blue, `${m} من ${from} إلى ${dest}\nبواسطة ${i.user}`, [], m.user);
      return i.reply({ embeds: [new EmbedBuilder().setColor(C.blue).setTitle('🔀 تم نقل العضو').setDescription(`${m}\n${from} ➜ ${dest}`)] });
    }

    case 'setnick': {
      if (xNeed(i, P.ManageNicknames)) return;
      const m = await g.members.fetch(i.options.getUser('user', true).id).catch(() => null);
      if (!m) return xFail(i, 'ما لقيت العضو بالسيرفر.');
      if (!m.manageable) return xFail(i, 'ما أكدر أغيّر اسمه (رتبته أعلى مني أو هو مالك السيرفر).');
      if (m.id !== i.user.id && i.user.id !== g.ownerId && m.roles.highest.position >= i.member.roles.highest.position) return xFail(i, 'رتبته أعلى منك أو مثل رتبتك.');
      const nick = (i.options.getString('nickname') || '').trim();
      await m.setNickname(nick || null, `${i.user.tag}`);
      sendLog(g, '🛠️ أمر المشرف — تغيير لقب', C.blue, `${m} ➜ ${nick || 'الاسم الأصلي'}\nبواسطة ${i.user}`, [], m.user);
      return xOk(i, nick ? `تم تغيير اسم ${m} إلى **${nick}**.` : `تم رجوع ${m} للاسم الأصلي.`);
    }

    case 'rank': {
      const target = i.options.getUser('user') || i.user;
      if (target.bot) return xFail(i, 'البوتات ما عندها رانك 😅');
      if (!XCanvas) return i.reply({ embeds: [await levelEmbedFor(g, target)] });
      await i.deferReply();
      const member = g.members.cache.get(target.id) || (await g.members.fetch(target.id).catch(() => null));
      try {
        const buf = await xRankCard(g, target, member);
        return i.editReply({ files: [new AttachmentBuilder(buf, { name: 'rank.png' })] });
      } catch (e) {
        console.error('rank card:', e.message);
        return i.editReply({ embeds: [await levelEmbedFor(g, target)] });
      }
    }

    case 'setxp': {
      if (xNeed(i, P.Administrator)) return;
      const target = i.options.getUser('user', true);
      if (target.bot) return xFail(i, 'البوتات ما عندها ليفل.');
      const amount = i.options.getInteger('amount', true);
      const u = getLevelUser(g.id, target.id);
      const before = levelFromXp(u.xp).level;
      u.xp = amount; levelsDirty = true; saveLevels();
      const after = levelFromXp(amount).level;
      sendLog(g, '🛠️ أمر المشرف — تعديل XP', C.blue, `${target}: ${amount} XP (ليفل ${before} ➜ ${after})\nبواسطة ${i.user}`, [], target);
      return xOk(i, `تم تحديد XP ${target} إلى **${amount}** (ليفل ${before} ➜ ${after}).`);
    }
  }
}

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (!i.guild) return;
    if (i.isChatInputCommand() && X_NAMES.has(i.commandName)) {
      const denied = cmdDenied(i);
      if (denied) return await denied;
      await xSlash(i);
      if (getCmdCfg(i.guild)[i.commandName]?.autoDel) setTimeout(() => i.deleteReply().catch(() => {}), 5000);
      return;
    }

    if (i.isButton()) {
      if (i.customId.startsWith('sr:')) return await xSelfRoleClick(i);
      if (i.customId === 'ap_open') return await xApplyOpen(i);
      if (i.customId.startsWith('ap_acc:') || i.customId.startsWith('ap_rej:')) return await xApplyDecide(i);
      return;
    }

    if (i.isModalSubmit()) {
      if (i.customId === 'ap_modal') return await xApplySubmit(i);

      if (i.customId.startsWith('eb:')) {
        if (!i.memberPermissions?.has(P.ManageMessages)) return xFail(i, 'ما عندك صلاحية.');
        const ch = i.guild.channels.cache.get(i.customId.slice(3));
        if (!ch?.isTextBased()) return xFail(i, 'الروم ما عاد موجود.');
        const title = i.fields.getTextInputValue('title').trim(), desc = i.fields.getTextInputValue('desc').trim();
        const image = i.fields.getTextInputValue('image').trim(), footer = i.fields.getTextInputValue('footer').trim();
        if (!title && !desc && !image) return xFail(i, 'لازم تكتب عنوان أو وصف أو صورة.');
        const e = new EmbedBuilder().setColor(xHex(i.fields.getTextInputValue('color')) ?? C.blue);
        if (title) e.setTitle(title);
        if (desc) e.setDescription(desc);
        if (image && xUrl(image)) e.setImage(image);
        if (footer) e.setFooter({ text: footer });
        await ch.send({ embeds: [e] });
        return xOk(i, `تم إرسال الإمبد بـ ${ch}.`);
      }

      if (i.customId.startsWith('rules:')) {
        if (!i.memberPermissions?.has(P.ManageGuild)) return xFail(i, 'ما عندك صلاحية.');
        const ch = i.guild.channels.cache.get(i.customId.slice(6));
        if (!ch?.isTextBased()) return xFail(i, 'الروم ما عاد موجود.');
        const title = i.fields.getTextInputValue('title').trim(), text = i.fields.getTextInputValue('text').trim();
        const hex = xHex(i.fields.getTextInputValue('color'));
        const old = xSect(i.guild, 'rules');
        const e = new EmbedBuilder().setColor(hex ?? 0xe8590c).setTitle(title).setDescription(rtlText(text).slice(0, 4096)).setTimestamp();
        let sent = null;
        if (old.messageId && old.channelId === ch.id) sent = await ch.messages.fetch(old.messageId).then((m) => m.edit({ embeds: [e] })).catch(() => null);
        if (!sent) sent = await ch.send({ embeds: [e] });
        xPut(i.guild, 'rules', { title, text, color: (hex ?? 0xe8590c).toString(16).padStart(6, '0'), channelId: ch.id, messageId: sent.id });
        return xOk(i, `تم ${old.messageId && old.channelId === ch.id ? 'تعديل' : 'إرسال'} رسالة القوانين بـ ${ch}.`);
      }
    }
  } catch (e) {
    console.error('extras:', e);
    const m = { content: '❌ صار خطأ، تأكد من صلاحيات البوت وحاول مرة ثانية.', ephemeral: true };
    if (i.isRepliable?.()) (i.replied || i.deferred ? i.followUp(m) : i.reply(m)).catch(() => {});
  }
});

const SLASH = [
  new SlashCommandBuilder().setName('clear').setDescription('حذف رسائل من الروم')
    .setDefaultMemberPermissions(P.ManageMessages).setDMPermission(false)
    .addIntegerOption((o) => o.setName('amount').setDescription('عدد الرسائل (1-100)').setMinValue(1).setMaxValue(100).setRequired(true))
    .addUserOption((o) => o.setName('user').setDescription('حذف رسائل عضو معين فقط (من آخر 100 رسالة)')),
  new SlashCommandBuilder().setName('slowmode').setDescription('تحديد الوضع البطيء للروم')
    .setDefaultMemberPermissions(P.ManageChannels).setDMPermission(false)
    .addIntegerOption((o) => o.setName('seconds').setDescription('الثواني (0 لإيقافه، الحد الأقصى 21600)').setMinValue(0).setMaxValue(21600).setRequired(true))
    .addChannelOption(channelOpt),
  lockCmd('lock', 'قفل الروم (منع الكتابة)'),
  lockCmd('unlock', 'فتح الروم'),
  new SlashCommandBuilder().setName('ban').setDescription('حظر عضو')
    .setDefaultMemberPermissions(P.BanMembers).setDMPermission(false)
    .addUserOption(userOpt).addStringOption(reasonOpt)
    .addIntegerOption((o) => o.setName('delete_days').setDescription('حذف رسائله من آخر كم يوم (0-7)').setMinValue(0).setMaxValue(7)),
  new SlashCommandBuilder().setName('unban').setDescription('إلغاء حظر عضو')
    .setDefaultMemberPermissions(P.BanMembers).setDMPermission(false)
    .addStringOption((o) => o.setName('user_id').setDescription('ايدي العضو المحظور').setRequired(true))
    .addStringOption(reasonOpt),
  new SlashCommandBuilder().setName('kick').setDescription('طرد عضو')
    .setDefaultMemberPermissions(P.KickMembers).setDMPermission(false)
    .addUserOption(userOpt).addStringOption(reasonOpt),
  timeoutCmd('timeout', 'إعطاء مهلة (تايم أوت) لعضو'),
  timeoutCmd('mute', 'كتم عضو (نفس التايم أوت)'),
  untimeoutCmd('untimeout', 'إزالة المهلة عن عضو'),
  untimeoutCmd('unmute', 'فك الكتم عن عضو'),
  new SlashCommandBuilder().setName('level').setDescription('فحص ليفل عضو').setDMPermission(false)
    .addUserOption((o) => o.setName('user').setDescription('العضو (إذا فارغ تشوف ليفلك)')),
  new SlashCommandBuilder().setName('top').setDescription('أعلى الأعضاء ليفل').setDMPermission(false),
  new SlashCommandBuilder().setName('leveltest').setDescription('اختبار رسالة تهنئة الليفل (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addIntegerOption((o) => o.setName('level').setDescription('رقم الليفل اللي يطلع بالرسالة (الافتراضي 2)').setMinValue(1).setMaxValue(1000))
    .addUserOption((o) => o.setName('user').setDescription('العضو اللي ينعمل له منشن (الافتراضي أنت)')),
  new SlashCommandBuilder().setName('addlevel').setDescription('زيادة ليفل لعضو (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addUserOption(userOpt)
    .addIntegerOption((o) => o.setName('amount').setDescription('كم ليفل تزيد').setMinValue(1).setMaxValue(1000).setRequired(true)),
  new SlashCommandBuilder().setName('removelevel').setDescription('تنقيص ليفل من عضو (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addUserOption(userOpt)
    .addIntegerOption((o) => o.setName('amount').setDescription('كم ليفل تنقص').setMinValue(1).setMaxValue(1000).setRequired(true)),
  new SlashCommandBuilder().setName('tiktok').setDescription('إشعارات تيك توك (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addSubcommand((c) => c.setName('check').setDescription('فحص قراءة كل الحسابات'))
    .addSubcommand((c) => c.setName('live').setDescription('إرسال إشعار بث الحين')
      .addStringOption((o) => o.setName('username').setDescription('اليوزر (اتركه فاضي = أول حساب)').setMaxLength(60)))
    .addSubcommand((c) => c.setName('video').setDescription('إرسال إشعار فيديو')
      .addStringOption((o) => o.setName('link').setDescription('رابط الفيديو (اختياري)'))
      .addStringOption((o) => o.setName('username').setDescription('اليوزر (اتركه فاضي = أول حساب)').setMaxLength(60))),
  new SlashCommandBuilder().setName('kicklive').setDescription('إشعارات كيك (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addSubcommand((c) => c.setName('check').setDescription('فحص قراءة كل الحسابات'))
    .addSubcommand((c) => c.setName('live').setDescription('إرسال إشعار بث الحين')
      .addStringOption((o) => o.setName('username').setDescription('اليوزر (اتركه فاضي = أول حساب)').setMaxLength(80))),
  new SlashCommandBuilder().setName('message').setDescription('تعديل رسائل الترحيب والتيك توك والكيك (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addSubcommand((c) => c.setName('edit').setDescription('تعديل نص أو لون رسالة')
      .addStringOption((o) => o.setName('type').setDescription('أي رسالة؟').setRequired(true)
        .addChoices(...Object.entries(MSG_DEFAULTS).map(([value, d]) => ({ name: d.label, value }))))
      .addStringOption((o) => o.setName('text').setDescription('النص الجديد (تكدر تستخدم {name} وغيرها)').setMaxLength(300))
      .addStringOption((o) => o.setName('color').setDescription('اللون بصيغة HEX مثل ff0000').setMaxLength(7)))
    .addSubcommand((c) => c.setName('show').setDescription('عرض النصوص الحالية'))
    .addSubcommand((c) => c.setName('reset').setDescription('رجوع رسالة للوضع الافتراضي')
      .addStringOption((o) => o.setName('type').setDescription('أي رسالة؟').setRequired(true)
        .addChoices(...Object.entries(MSG_DEFAULTS).map(([value, d]) => ({ name: d.label, value }))))),
  new SlashCommandBuilder().setName('setup').setDescription('تغيير روم من رومات البوت (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addStringOption((o) => o.setName('type').setDescription('أي روم تريد تغيّر؟').setRequired(true)
      .addChoices(...Object.entries(CHANNEL_SETTINGS).map(([value, d]) => ({ name: d.label, value }))))
    .addChannelOption((o) => o.setName('channel').setDescription('الروم الجديد').setRequired(true)
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildCategory)),
  new SlashCommandBuilder().setName('setrole').setDescription('تحديد رتبة من رتب البوت (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addStringOption((o) => o.setName('type').setDescription('أي رتبة تريد تحدد؟').setRequired(true)
      .addChoices(...Object.entries(ROLE_SETTINGS).map(([value, d]) => ({ name: d.label, value }))))
    .addRoleOption((o) => o.setName('role').setDescription('الرتبة').setRequired(true)),
  new SlashCommandBuilder().setName('channels').setDescription('عرض الرومات الحالية للبوت (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false),
  new SlashCommandBuilder().setName('welcomeimage').setDescription('تغيير صورة الترحيب (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addAttachmentOption((o) => o.setName('image').setDescription('الصورة الجديدة (png / jpg / webp / gif)').setRequired(true)),
  new SlashCommandBuilder().setName('boostimage').setDescription('تغيير صورة رسالة البوست لهذا السيرفر (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addAttachmentOption((o) => o.setName('image').setDescription('الصورة الجديدة (png / jpg / webp / gif)'))
    .addBooleanOption((o) => o.setName('remove').setDescription('مسح الصورة بدل رفع وحدة جديدة')),
  new SlashCommandBuilder().setName('socialimage').setDescription('تغيير صورة إشعار التيك توك أو الكيك لهذا السيرفر (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addStringOption((o) => o.setName('type').setDescription('الإشعار').setRequired(true)
      .addChoices({ name: 'TikTok', value: 'tiktok' }, { name: 'Kick', value: 'kick' }))
    .addAttachmentOption((o) => o.setName('image').setDescription('الصورة الجديدة (png / jpg / webp / gif)'))
    .addStringOption((o) => o.setName('username').setDescription('اليوزر اللي تريد له صورة خاصة (اتركه فاضي = صورة عامة للمنصة)').setMaxLength(80))
    .addBooleanOption((o) => o.setName('remove').setDescription('مسح الصورة بدل رفع وحدة جديدة')),
  new SlashCommandBuilder().setName('account').setDescription('تغيير حساب التيك توك أو الكيك (للأدمن)')
    .setDefaultMemberPermissions(P.Administrator).setDMPermission(false)
    .addSubcommand((c) => c.setName('tiktok').setDescription('تعيين يوزر تيك توك واحد فقط (يستبدل كل القديم)')
      .addStringOption((o) => o.setName('username').setDescription('اليوزر (مع أو بدون @)').setRequired(true).setMaxLength(60)))
    .addSubcommand((c) => c.setName('kick').setDescription('تعيين يوزر كيك واحد فقط (يستبدل كل القديم)')
      .addStringOption((o) => o.setName('username').setDescription('اليوزر أو رابط القناة').setRequired(true).setMaxLength(80)))
    .addSubcommand((c) => c.setName('add').setDescription('إضافة يوزر جديد بدون ما يتمسح القديم')
      .addStringOption((o) => o.setName('platform').setDescription('المنصة').setRequired(true)
        .addChoices({ name: 'TikTok', value: 'tiktok' }, { name: 'Kick', value: 'kick' }))
      .addStringOption((o) => o.setName('username').setDescription('اليوزر أو الرابط').setRequired(true).setMaxLength(80)))
    .addSubcommand((c) => c.setName('remove').setDescription('حذف يوزر من القائمة')
      .addStringOption((o) => o.setName('platform').setDescription('المنصة').setRequired(true)
        .addChoices({ name: 'TikTok', value: 'tiktok' }, { name: 'Kick', value: 'kick' }))
      .addStringOption((o) => o.setName('username').setDescription('اليوزر أو الرابط').setRequired(true).setMaxLength(80)))
    .addSubcommand((c) => c.setName('show').setDescription('عرض كل الحسابات الحالية')),
  new SlashCommandBuilder().setName('automod').setDescription('قواعد AutoMod للسيرفر (للأدمن)')
    .setDefaultMemberPermissions(P.ManageGuild).setDMPermission(false)
    .addSubcommand((c) => c.setName('setup').setDescription('إنشاء قواعد AutoMod (روابط، دعوات، سبام، منشن...)')
      .addIntegerOption((o) => o.setName('timeout_minutes').setDescription('تايم أوت للمخالف بالدقائق (0 = بدون)').setMinValue(0).setMaxValue(1440))
      .addChannelOption((o) => o.setName('alert_channel').setDescription('روم يوصله تنبيه عند كل مخالفة').addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((c) => c.setName('remove').setDescription('حذف قواعد AutoMod اللي أنشأها البوت')),
  new SlashCommandBuilder().setName('help').setDescription('لوحة أوامر البوت').setDMPermission(false),
].concat(X_COMMANDS).map((c) => c.toJSON()).concat(premium.commands);

client.once(Events.ClientReady, async () => {
  try {
    // تسجيل Global (يبين بالبروفايل)
    await client.application.commands.set(SLASH);
    premium.startExpiryCheck(client);

    // مسح أوامر السيرفرات القديمة حتى ما تتكرر الأوامر
    for (const g of client.guilds.cache.values()) {
      await g.commands.set([]).catch(() => {});
    }
    console.log('✅ أوامر السلاش اتسجلت Global');
  } catch (e) {
    console.error('slash register:', e.message);
  }
});

// يتأكد من العضو والرتب قبل أي إجراء
async function checkTarget(i, user, flag) {
  if (user.id === i.user.id) return { err: 'ما تكدر تسوي هذا على نفسك.' };
  if (user.id === client.user.id) return { err: 'ما أكدر أسويها على نفسي 😅' };
  if (user.id === i.guild.ownerId) return { err: 'ما تكدر على مالك السيرفر.' };
  const member = await i.guild.members.fetch(user.id).catch(() => null);
  if (member) {
    if (i.user.id !== i.guild.ownerId && member.roles.highest.position >= i.member.roles.highest.position)
      return { err: 'رتبته أعلى منك أو مثل رتبتك.' };
    if (flag && !member[flag]) return { err: 'رتبته أعلى من رتبة البوت، ارفع رتبة البوت فوقه.' };
  }
  return { member };
}

const slashDone = (i, title, color, target, fields = []) =>
  i.reply({
    embeds: [
      new EmbedBuilder().setColor(color).setTitle(title).setDescription(`${target}`)
        .addFields(...fields, { name: 'بواسطة', value: `${i.user}`, inline: true }).setTimestamp(),
    ],
  });

// حفظ صورة لهذا السيرفر فقط (ترحيب / تيك توك / كيك)
async function saveImageCommand(i, kind) {
  const isSocial = kind === 'tiktok' || kind === 'kick';
  const uname = isSocial ? (kind === 'tiktok' ? normTT : normKK)(i.options.getString('username') || '') : '';
  const remove = (isSocial || kind === 'boost') && i.options.getBoolean('remove') === true;
  if (uname) {
    const list = kind === 'tiktok' ? ttUsersOf(i.guild) : kkSlugsOf(i.guild);
    if (!list.some((x) => x.toLowerCase() === uname.toLowerCase()))
      return fail(i, 'هذا اليوزر مو ضمن حسابات السيرفر، أضفه أول بـ /account add.');
  }
  if (remove) {
    if (uname) removeImageFiles(kind, i.guild.id, uname); else removeGuildImage(kind, i.guild.id);
    return i.reply({ content: uname ? `✅ انمسحت الصورة الخاصة بـ **${uname}**.` : '✅ انمسحت صورة الإشعار لهذا السيرفر.', ephemeral: true });
  }
  const att = i.options.getAttachment('image');
  if (!att) return fail(i, 'ارفع صورة، أو فعّل خيار remove إذا تريد تمسح الصورة.');
  const ext = (att.name.split('.').pop() || '').toLowerCase();
  if (!att.contentType?.startsWith('image/') || !IMG_EXTS.includes(ext))
    return fail(i, 'لازم ترفع صورة بصيغة png / jpg / webp / gif.');
  if (att.size > 8 * 1024 * 1024) return fail(i, 'حجم الصورة كبير، الحد الأقصى 8MB.');
  await i.deferReply({ ephemeral: true });
  const file = path.join(__dirname, `${imgBase(kind, i.guild.id, uname)}.${ext}`);
  try {
    const res = await fetch(att.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    // نمسح القديمة لهذا السيرفر (أو اليوزر) بس
    removeImageFiles(kind, i.guild.id, uname);
    if (!uname) clearImageTombstone(kind, i.guild.id);
    fs.writeFileSync(file, buf);
  } catch (e) {
    return i.editReply(`❌ فشل حفظ الصورة: ${e.message}`);
  }
  return i.editReply({
    content: uname ? `✅ تم حفظ صورة خاصة بـ **${uname}**.` : `✅ تم تغيير الصورة لهذا السيرفر فقط.`,
    files: [new AttachmentBuilder(file, { name: `${kind}.${ext}` })],
  });
}
const fail = (i, msg) => i.reply({ content: `❌ ${msg}`, ephemeral: true });

async function levelEmbedFor(guild, target) {
  const member = guild.members.cache.get(target.id) || (await guild.members.fetch(target.id).catch(() => null));
  const u = getLevelUser(guild.id, target.id);
  const { level, current, need } = levelFromXp(u.xp);
  const { rank, total } = getRank(guild.id, target.id);
  return new EmbedBuilder()
    .setColor(0xe8590c)
    .setTitle(`📊 ليفل ${member?.displayName || target.username}`)
    .setThumbnail(target.displayAvatarURL())
    .setDescription(`${progressBar(current, need)}\n**${current} / ${need}** XP للليفل القادم`)
    .addFields(
      { name: '🏅 الليفل', value: `${level}`, inline: true },
      { name: '🏆 الترتيب', value: u.xp ? `#${rank} من ${total}` : 'بدون ترتيب', inline: true },
      { name: '✨ مجموع XP', value: `${u.xp}`, inline: true },
      { name: '💬 الرسائل', value: `${u.msgs}`, inline: true },
      { name: '🎙️ وقت الفويس', value: fmtVoice(u.voice), inline: true },
    );
}


/* ===================== /help (داش بورد الأوامر) ===================== */

const HELP_CATS = {
  mod: {
    emoji: '🛡️', label: 'الإشراف', desc: 'حظر، طرد، تايم أوت، مسح، قفل الرومات',
    cmds: [
      ['/ban user [delete_days] [reason]', 'حظر عضو', P.BanMembers],
      ['/unban user_id [reason]', 'إلغاء حظر عضو', P.BanMembers],
      ['/kick user [reason]', 'طرد عضو', P.KickMembers],
      ['/timeout user duration [unit] [reason]', 'إعطاء مهلة لعضو', P.ModerateMembers],
      ['/mute user duration [unit] [reason]', 'كتم عضو (نفس التايم أوت)', P.ModerateMembers],
      ['/untimeout user [reason]', 'إزالة المهلة', P.ModerateMembers],
      ['/unmute user [reason]', 'فك الكتم', P.ModerateMembers],
      ['/clear amount [user]', 'حذف رسائل من الروم', P.ManageMessages],
      ['/slowmode seconds [channel]', 'الوضع البطيء للروم', P.ManageChannels],
      ['/lock [channel] [reason]', 'قفل الروم', P.ManageChannels],
      ['/unlock [channel] [reason]', 'فتح الروم', P.ManageChannels],
    ],
  },
  level: {
    emoji: '📊', label: 'الليفل', desc: 'فحص الليفل والترتيب وإدارته',
    cmds: [
      ['/level [user]', 'فحص ليفل عضو (أو ليفلك)', null],
      ['/top', 'أعلى 10 أعضاء ليفل', null],
      ['/rank [user]', 'كرت الرانك والليفل', null],
      ['/setxp user amount', 'تحديد XP عضو بالضبط', P.Administrator],
      ['/addlevel user amount', 'زيادة ليفل لعضو', P.Administrator],
      ['/removelevel user amount', 'تنقيص ليفل من عضو', P.Administrator],
      ['/leveltest [level] [user]', 'اختبار رسالة تهنئة الليفل', P.Administrator],
    ],
  },
  notify: {
    emoji: '📢', label: 'الإشعارات', desc: 'إشعارات تيك توك وكيك',
    cmds: [
      ['/tiktok check', 'فحص قراءة حساب تيك توك', P.Administrator],
      ['/tiktok live', 'إرسال إشعار لايف تيك توك', P.Administrator],
      ['/tiktok video [link]', 'إرسال إشعار فيديو جديد', P.Administrator],
      ['/kicklive check', 'فحص قراءة حساب كيك', P.Administrator],
      ['/kicklive live', 'إرسال إشعار لايف كيك', P.Administrator],
    ],
  },
  settings: {
    emoji: '⚙️', label: 'الإعدادات', desc: 'الرومات والرتب والرسائل',
    cmds: [
      ['/setup type channel', 'تغيير روم من رومات البوت', P.Administrator],
      ['/setrole type role', 'تحديد رتبة من رتب البوت', P.Administrator],
      ['/channels', 'عرض الرومات والرتب الحالية', P.Administrator],
      ['/message show', 'عرض نصوص الرسائل الحالية', P.Administrator],
      ['/message edit type [text] [color]', 'تعديل نص أو لون رسالة', P.Administrator],
      ['/message reset type', 'رجوع رسالة للافتراضي', P.Administrator],
      ['/welcomeimage image', 'تغيير صورة الترحيب', P.Administrator],
      ['/boostimage image', 'تغيير صورة رسالة البوست', P.Administrator],
      ['/socialimage type image', 'تغيير صورة إشعار تيك توك أو كيك', P.Administrator],
      ['/account tiktok username', 'تغيير يوزر التيك توك', P.Administrator],
      ['/account kick username', 'تغيير يوزر الكيك', P.Administrator],
      ['/account show', 'عرض الحسابات الحالية', P.Administrator],
    ],
  },
  tools: {
    emoji: '🧰', label: 'أدوات السيرفر', desc: 'إمبد، ردود تلقائية، رتب، تقديم، قوانين، كروت',
    cmds: [
      ['/embed [channel]', 'منشئ الإمبد', P.ManageMessages],
      ['/autoreply add|remove|list', 'الرد التلقائي', P.ManageGuild],
      ['/autoline add|remove|list', 'الخط التلقائي بروم', P.ManageGuild],
      ['/autoreact add|remove|list', 'التفاعل التلقائي بروم', P.ManageGuild],
      ['/selfrole add|remove|list|panel', 'الرتب ذاتية الأخذ', P.ManageRoles],
      ['/apply setup|questions|panel|status', 'نظام التقديم', P.ManageGuild],
      ['/rules [channel]', 'رسالة القوانين', P.ManageGuild],
      ['/welcomecard set|preview', 'كرت الترحيب بصورة العضو', P.ManageGuild],
      ['/hide [channel]', 'إخفاء روم', P.ManageChannels],
      ['/unhide [channel]', 'إظهار روم', P.ManageChannels],
      ['/move user channel', 'نقل عضو لروم صوتي', P.MoveMembers],
      ['/setnick user [nickname]', 'تغيير اسم عضو', P.ManageNicknames],
    ],
  },
  general: {
    emoji: '✨', label: 'عام', desc: 'أوامر متاحة للجميع',
    cmds: [
      ['/help', 'لوحة أوامر البوت', null],
      ['/level [user]', 'فحص ليفل عضو', null],
      ['/top', 'أعلى الأعضاء ليفل', null],
    ],
  },
};

// يبني الداش بورد: يعرض بس الأوامر اللي يكدر العضو يستخدمها
function helpView(perms, catKey = null) {
  const visible = Object.entries(HELP_CATS)
    .map(([k, c]) => [k, { ...c, cmds: c.cmds.filter(([, , p]) => !p || perms.has(p)) }])
    .filter(([, c]) => c.cmds.length);

  const embed = new EmbedBuilder().setColor(0xe8590c).setTimestamp();
  const cat = visible.find(([k]) => k === catKey)?.[1];

  if (!cat) {
    const total = visible.reduce((n, [, c]) => n + c.cmds.length, 0);
    embed
      .setTitle('📖 لوحة أوامر البوت')
      .setDescription(
        'اختار قسم من القائمة تحت حتى تشوف أوامره.\n\n' +
        visible.map(([, c]) => `${c.emoji} **${c.label}** — ${c.desc} \`(${c.cmds.length})\``).join('\n')
      )
      .setFooter({ text: `${total} أمر متاح لك` });
  } else {
    embed
      .setTitle(`${cat.emoji} أوامر ${cat.label}`)
      .setDescription(cat.cmds.map(([usage, d]) => `**\`${usage}\`**\n↳ ${d}`).join('\n\n'))
      .setFooter({ text: '[ ] = اختياري' });
  }

  const menu = new StringSelectMenuBuilder()
    .setCustomId('help_menu')
    .setPlaceholder('اختر قسم الأوامر')
    .addOptions([
      { label: 'الرئيسية', value: 'home', emoji: '🏠', default: !cat },
      ...visible.map(([k, c]) => ({ label: c.label, description: c.desc.slice(0, 100), value: k, emoji: c.emoji, default: cat === c })),
    ]);

  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

// إعدادات الأمر من اللوحة: تفعيل / رومات / رتب / حد أقصى. يرجع رد الرفض أو null
function cmdDenied(i) {
  const cc = getCmdCfg(i.guild)[i.commandName];
  if (!cc) return null;
  const deny = (t) => i.reply({ content: t, ephemeral: true });
  if (!cc.on) return deny('⛔ هذا الأمر معطّل بهذا السيرفر.');
  if (i.memberPermissions?.has(P.Administrator)) return null;
  const mr = i.member?.roles?.cache ? [...i.member.roles.cache.keys()] : (Array.isArray(i.member?.roles) ? i.member.roles : []);
  if (cc.noChannels.includes(i.channelId)) return deny('⛔ هذا الأمر معطّل بهذا الروم.');
  if (cc.channels.length && !cc.channels.includes(i.channelId))
    return deny(`⛔ هذا الأمر يشتغل فقط بـ ${cc.channels.map((x) => `<#${x}>`).join(' ')}.`);
  if (cc.noRoles.some((r) => mr.includes(r))) return deny('⛔ رتبتك ما تسمح لك تستخدم هذا الأمر.');
  if (cc.roles.length && !cc.roles.some((r) => mr.includes(r)))
    return deny(`⛔ هذا الأمر للي عنده وحدة من هالرتب: ${cc.roles.map((x) => `<@&${x}>`).join(' ')}`);
  const def = CMD_LIST.find((c) => c.key === i.commandName);
  if (cc.limit > 0 && def?.limit && !cc.bypass.some((r) => mr.includes(r))) {
    const v = i.options.getInteger(def.limit);
    if (v !== null && v > cc.limit) return deny(`⛔ الحد الأقصى لهذا الأمر ${cc.limit}.`);
  }
  return null;
}

async function handleSlash(i) {
  const denied = cmdDenied(i);
  if (denied) return denied;
  const why = i.options.getString('reason') || 'بدون سبب';
  const audit = `${i.user.tag} | ${why}`.slice(0, 512);

  switch (i.commandName) {
    case 'welcomeimage':
      return saveImageCommand(i, 'welcome');

    case 'boostimage':
      return saveImageCommand(i, 'boost');

    case 'socialimage':
      return saveImageCommand(i, i.options.getString('type', true));

    case 'account': {
      const sub = i.options.getSubcommand();
      if (sub === 'show') {
        const tt = ttUsersOf(i.guild), kk = kkSlugsOf(i.guild);
        return i.reply({
          content: `**حسابات هذا السيرفر**\n**TikTok:** ${tt.length ? tt.map((u) => `@${u}`).join('، ') : '— غير محدد'}\n**Kick:** ${kk.length ? kk.join('، ') : '— غير محدد'}`,
          ephemeral: true,
        });
      }
      const raw = i.options.getString('username', true).trim();
      await i.deferReply({ ephemeral: true });

      // tiktok / kick = تعيين يوزر واحد (يستبدل الكل)، add = إضافة، remove = حذف
      const mode = (sub === 'add' || sub === 'remove') ? sub : 'set';
      const platform = mode === 'set' ? sub : i.options.getString('platform', true);
      const isTT = platform === 'tiktok';
      const label = isTT ? 'تيك توك' : 'كيك';

      const u = isTT ? normTT(raw) : normKK(raw);
      if (!(isTT ? /^[A-Za-z0-9._]{2,24}$/ : /^[a-z0-9_-]{2,40}$/).test(u)) return i.editReply(`❌ يوزر ${label} غير صالح.`);

      const store = isTT ? accSaved.tiktok : accSaved.kick;
      const stateObj = isTT ? ttState : kkState;
      const save = isTT ? saveTT : saveKK;
      const list = isTT ? ttUsersOf(i.guild) : kkSlugsOf(i.guild);
      const fmt = (x) => (isTT ? `@${x}` : x);
      const same = (a, b) => a.toLowerCase() === b.toLowerCase();

      let next;
      if (mode === 'set') {
        next = [u];
        stateObj[i.guild.id] = {};                  // نبدي من الصفر حتى ما يطلع إشعار غلط
      } else if (mode === 'add') {
        if (list.some((x) => same(x, u))) return i.editReply(`ℹ️ **${fmt(u)}** مضاف من قبل.`);
        if (list.length >= MAX_ACCOUNTS) return i.editReply(`❌ وصلت للحد الأقصى (${MAX_ACCOUNTS} حسابات لكل منصة). احذف حساب أول.`);
        next = [...list, u];                        // اليوزر الجديد ما يرسل إشعار قديم (أول فحص يسجل الحالة بس)
      } else {
        const gone = list.find((x) => same(x, u));
        if (!gone) return i.editReply(`❌ **${fmt(u)}** مو موجود بقائمة ${label}.\nالحسابات: ${list.map(fmt).join('، ') || '— لا شي'}`);
        next = list.filter((x) => !same(x, u));
        if (stateObj[i.guild.id]?.users) delete stateObj[i.guild.id].users[gone];
      }

      store[i.guild.id] = next; saveAcc();          // يتغير لهذا السيرفر بس
      save();

      if (mode === 'remove') {
        return i.editReply(`✅ انحذف **${fmt(u)}**\nحسابات ${label} الحالية: ${next.map(fmt).join('، ') || '— لا شي'}`);
      }
      const head = mode === 'add' ? `تمت إضافة **${fmt(u)}**` : `تم تعيين حساب ${label} إلى **${fmt(u)}**`;
      const all = `حسابات ${label} الحالية: ${next.map(fmt).join('، ')}`;
      try {
        const d = isTT ? await fetchTikTok(u) : await fetchKick(u);
        return i.editReply(`✅ ${head}\nقاري الحساب: **${d.nickname}**\n${all}`);
      } catch (e) {
        return i.editReply(`⚠️ ${head} بس فشلت قراءته: ${e.message}\n${all}`);
      }
    }

    case 'automod': {
      const sub = i.options.getSubcommand();
      await i.deferReply({ ephemeral: true });
      if (sub === 'remove') {
        const n = await removeAutomod(i.guild);
        return i.editReply(`🗑️ انحذفت ${n} قاعدة AutoMod من البوت.`);
      }
      if (!premium.isPremium(i.guild.id)) return i.editReply('عليك الاشتراك وتفعيل الميزة أولاً 🔒 (استخدم /redeem بكود التفعيل)');
      const mins = i.options.getInteger('timeout_minutes') ?? 0;
      const alertCh = i.options.getChannel('alert_channel');
      const r = await setupAutomod(i.guild, { timeoutSec: mins * 60, alertChannelId: alertCh?.id || null });
      const lines = [`✅ أنشأت **${r.created}** قاعدة AutoMod.`];
      if (r.errors.length) lines.push('⚠️ ' + r.errors.join('\n⚠️ '));
      return i.editReply(lines.join('\n'));
    }

    case 'help':
      return i.reply({ ...helpView(i.memberPermissions), ephemeral: true });

    case 'ban': {
      const user = i.options.getUser('user', true);
      const chk = await checkTarget(i, user, 'bannable');
      if (chk.err) return fail(i, chk.err);
      const days = i.options.getInteger('delete_days') ?? 0;
      await i.guild.members.ban(user.id, { reason: audit, deleteMessageSeconds: days * 86400 });
      return slashDone(i, '🔨 تم حظر عضو', C.red, `${user.tag} (${user.id})`, [{ name: 'السبب', value: why, inline: true }]);
    }

    case 'unban': {
      const id = i.options.getString('user_id', true).trim();
      if (!/^\d{17,20}$/.test(id)) return fail(i, 'الايدي غلط.');
      const ok = await i.guild.members.unban(id, audit).then(() => true).catch(() => false);
      if (!ok) return fail(i, 'هذا العضو مو محظور أو الايدي غلط.');
      return slashDone(i, '✅ تم إلغاء الحظر', C.green, `<@${id}> (${id})`, [{ name: 'السبب', value: why, inline: true }]);
    }

    case 'kick': {
      const user = i.options.getUser('user', true);
      const chk = await checkTarget(i, user, 'kickable');
      if (chk.err) return fail(i, chk.err);
      if (!chk.member) return fail(i, 'العضو مو بالسيرفر.');
      await chk.member.kick(audit);
      return slashDone(i, '👢 تم طرد عضو', C.orange, `<@${user.id}>`, [{ name: 'السبب', value: why, inline: true }]);
    }

    case 'timeout':
    case 'mute': {
      const user = i.options.getUser('user', true);
      const chk = await checkTarget(i, user, 'moderatable');
      if (chk.err) return fail(i, chk.err);
      if (!chk.member) return fail(i, 'العضو مو بالسيرفر.');
      const ms = i.options.getInteger('duration', true) * UNITS[i.options.getString('unit') || 'm'];
      if (ms > 28 * UNITS.d) return fail(i, 'أقصى مدة 28 يوم.');
      await chk.member.timeout(ms, audit);
      return slashDone(i, '⏳ تم إعطاء مهلة', C.orange, `${user}`, [
        { name: 'تنتهي', value: `<t:${Math.floor((Date.now() + ms) / 1000)}:R>`, inline: true },
        { name: 'السبب', value: why, inline: true },
      ]);
    }

    case 'untimeout':
    case 'unmute': {
      const user = i.options.getUser('user', true);
      const chk = await checkTarget(i, user, 'moderatable');
      if (chk.err) return fail(i, chk.err);
      if (!chk.member) return fail(i, 'العضو مو بالسيرفر.');
      await chk.member.timeout(null, audit);
      return slashDone(i, '✅ تمت إزالة المهلة', C.green, `${user}`);
    }

    case 'clear': {
      const amount = i.options.getInteger('amount', true);
      const user = i.options.getUser('user');
      const ch = i.channel;
      if (!ch || ch.type !== ChannelType.GuildText) return fail(i, 'هذا الأمر يشتغل بالرومات الكتابية فقط.');
      if (!ch.permissionsFor(i.guild.members.me).has([P.ManageMessages, P.ReadMessageHistory]))
        return fail(i, 'البوت يحتاج صلاحية "إدارة الرسائل" و"قراءة سجل الرسائل" بهذا الروم.');

      await i.deferReply({ ephemeral: true });
      let target = amount;
      if (user) {
        const recent = await ch.messages.fetch({ limit: 100 });
        target = [...recent.filter((m) => m.author.id === user.id).values()].slice(0, amount);
        if (!target.length) return i.editReply('❌ ماكو رسائل لهذا العضو بآخر 100 رسالة.');
      }
      const deleted = await ch.bulkDelete(target, true); // true = يتجاهل الرسائل الأقدم من 14 يوم
      if (!deleted.size) return i.editReply('❌ ما انحذف شي (الرسائل أقدم من 14 يوم، ديسكورد ما يسمح بحذفها).');
      const total = user ? target.length : amount;
      const note = deleted.size < total ? `\n⚠️ الباقي أقدم من 14 يوم ما يمكن حذفه.` : '';
      return i.editReply(`🧹 انحذفت **${deleted.size}** رسالة${user ? ` من ${user}` : ''}.${note}`);
    }

    case 'slowmode': {
      const seconds = i.options.getInteger('seconds', true);
      const ch = i.options.getChannel('channel') || i.channel;
      if (!ch || ch.type !== ChannelType.GuildText) return fail(i, 'اختار روم كتابي.');
      if (!ch.permissionsFor(i.guild.members.me).has(P.ManageChannels))
        return fail(i, 'البوت يحتاج صلاحية "إدارة الرومات".');
      await ch.setRateLimitPerUser(seconds, `${i.user.tag} | slowmode`);
      return slashDone(i, seconds ? '🐢 تم تفعيل الوضع البطيء' : '⚡ تم إيقاف الوضع البطيء', seconds ? C.yellow : C.green, `${ch}`,
        seconds ? [{ name: 'المدة', value: `${seconds} ثانية`, inline: true }] : []);
    }

    case 'lock':
    case 'unlock': {
      const locking = i.commandName === 'lock';
      const ch = i.options.getChannel('channel') || i.channel;
      if (!ch || ch.type !== ChannelType.GuildText) return fail(i, 'اختار روم كتابي.');
      if (!ch.permissionsFor(i.guild.members.me).has([P.ManageChannels, P.ManageRoles]))
        return fail(i, 'البوت يحتاج صلاحيتي "إدارة الرومات" و"إدارة الرتب".');

      // نقفل @everyone ورتبة العضو (إذا محطوطة بالإعدادات)
      const roleIds = [i.guild.roles.everyone.id];
      const memberRoleId = gset(i.guild, 'member');
      if (memberRoleId && i.guild.roles.cache.has(memberRoleId)) roleIds.push(memberRoleId);

      // القفل = منع، الفتح = رجوع للوضع الافتراضي (null) مو سماح مفتوح
      const value = locking ? false : null;
      for (const id of roleIds) {
        await ch.permissionOverwrites.edit(id, { SendMessages: value, SendMessagesInThreads: value }, { reason: audit });
      }

      if (ch.id !== i.channel.id)
        ch.send(locking ? '🔒 تم قفل هذا الروم.' : '🔓 تم فتح هذا الروم.').catch(() => {});
      return slashDone(i, locking ? '🔒 تم قفل الروم' : '🔓 تم فتح الروم', locking ? C.red : C.green, `${ch}`,
        locking ? [{ name: 'السبب', value: why, inline: true }] : []);
    }

    case 'level': {
      const target = i.options.getUser('user') || i.user;
      if (target.bot) return fail(i, 'البوتات ما عندها ليفل 😅');
      return i.reply({ embeds: [await levelEmbedFor(i.guild, target)] });
    }

    case 'leveltest': {
      const target = i.options.getUser('user') || i.user;
      const lvl = i.options.getInteger('level') ?? 2;
      const ch = i.guild.channels.cache.get(gset(i.guild, 'level')) || i.channel;
      sendLevelUp(i.guild, i.channel, levelUpText(target, lvl, i.guild));
      return i.reply({ content: `✅ انرسلت رسالة الاختبار بـ ${ch}`, ephemeral: true });
    }

    case 'addlevel':
    case 'removelevel': {
      const adding = i.commandName === 'addlevel';
      const target = i.options.getUser('user', true);
      if (target.bot) return fail(i, 'البوتات ما عندها ليفل 😅');
      const amount = i.options.getInteger('amount', true);

      const u = getLevelUser(i.guild.id, target.id);
      const oldLevel = levelFromXp(u.xp).level;
      const newLevel = Math.max(0, Math.min(1000, oldLevel + (adding ? amount : -amount)));
      if (newLevel === oldLevel) return fail(i, adding ? 'وصل للحد الأعلى.' : 'ليفله 0 أصلاً، ما يتنقص أكثر.');

      u.xp = xpAtLevel(newLevel); // يبدي من أول الليفل الجديد
      levelsDirty = true;
      saveLevels();

      await slashDone(i, adding ? '⬆️ تم زيادة ليفل' : '⬇️ تم تنقيص ليفل', adding ? C.green : C.red, `${target}`, [
        { name: 'قبل', value: `${oldLevel}`, inline: true },
        { name: 'بعد', value: `${newLevel}`, inline: true },
      ]);
      if (adding) sendLevelUp(i.guild, i.channel, levelUpText(target, newLevel, i.guild));
      return;
    }

    case 'top': {
      const { sorted } = getRank(i.guild.id, i.user.id);
      if (!sorted.length) return fail(i, 'ماكو أحد عنده XP لحد الحين.');
      const medals = ['🥇', '🥈', '🥉'];
      const lines = sorted.slice(0, 10).map(([id, d], n) =>
        `${medals[n] || `**${n + 1}.**`} <@${id}> — ليفل **${levelFromXp(d.xp).level}** (${d.xp} XP)`
      );
      const embed = new EmbedBuilder().setColor(0xe8590c).setTitle('🏆 أعلى الأعضاء ليفل').setDescription(lines.join('\n'));
      return i.reply({ embeds: [embed], allowedMentions: { parse: [] } });
    }

    case 'setup': {
      const key = i.options.getString('type', true);
      const ch = i.options.getChannel('channel', true);
      const def = CHANNEL_SETTINGS[key];
      if (!def) return fail(i, 'نوع غير معروف.');
      if (!def.types.includes(ch.type)) return fail(i, `${def.label} لازم يكون ${def.hint}.`);
      if (key === 'tempvoice' && !premium.isPremium(i.guild.id)) return fail(i, 'عليك الاشتراك وتفعيل الميزة أولاً 🔒 (استخدم /redeem بكود التفعيل)');
      saveSetting(i.guild.id, key, ch.id);
      return i.reply({ content: `✅ تم تغيير **${def.label}** إلى ${ch}`, ephemeral: true, allowedMentions: { parse: [] } });
    }

    case 'setrole': {
      const key = i.options.getString('type', true);
      const role = i.options.getRole('role', true);
      const def = ROLE_SETTINGS[key];
      if (!def) return fail(i, 'نوع غير معروف.');
      if (key !== 'support' && role.position >= i.guild.members.me.roles.highest.position)
        return fail(i, 'رتبة البوت لازم تكون أعلى من هذي الرتبة حتى يكدر يعطيها.');
      saveSetting(i.guild.id, key, role.id);
      return i.reply({ content: `✅ تم تغيير **${def.label}** إلى ${role}`, ephemeral: true, allowedMentions: { parse: [] } });
    }

    case 'channels': {
      const lines = Object.entries(ALL_SETTINGS).map(([key, d]) => {
        const id = gset(i.guild, key);
        const ids = String(id || '').split(',');
        const ok = id && ids.every((x) => (d.role ? i.guild.roles.cache.has(x) : i.guild.channels.cache.has(x)));
        const mention = d.role ? ids.map((x) => `<@&${x}>`).join(' ') : `<#${id}>`;
        return `**${d.label}:** ${ok ? mention : id ? `❌ غير موجود (${id})` : '— غير محدد'}`;
      });
      const embed = new EmbedBuilder().setColor(C.blue).setTitle('⚙️ رومات البوت').setDescription(lines.join('\n'));
      return i.reply({ embeds: [embed], ephemeral: true, allowedMentions: { parse: [] } });
    }

    case 'message': {
      const sub = i.options.getSubcommand();
      if (sub === 'show') {
        const lines = Object.entries(MSG_DEFAULTS).map(([key, d]) => {
          const m = getMsg(key, i.guild);
          return `**${d.label}**\nالنص: ${m.text}\nاللون: #${m.color}\nالمتغيرات: ${d.vars}`;
        });
        return i.reply({ embeds: [new EmbedBuilder().setColor(C.blue).setTitle('✉️ رسائل البوت').setDescription(lines.join('\n\n'))], ephemeral: true });
      }
      const key = i.options.getString('type', true);
      if (!MSG_DEFAULTS[key]) return fail(i, 'نوع غير معروف.');
      if (sub === 'reset') {
        // نخزن القيم الافتراضية صراحةً حتى تلغي أي قيمة قديمة مشتركة
        (msgSaved[i.guild.id] ||= {})[key] = { text: MSG_DEFAULTS[key].text, color: MSG_DEFAULTS[key].color };
        saveMsgs();
        return i.reply({ content: `✅ رجعت **${MSG_DEFAULTS[key].label}** للوضع الافتراضي.`, ephemeral: true });
      }
      const text = i.options.getString('text');
      const color = i.options.getString('color');
      if (!text && !color) return fail(i, 'اكتب النص الجديد أو اللون (أو الاثنين).');
      if (color && !/^#?[0-9a-fA-F]{6}$/.test(color)) return fail(i, 'اللون لازم يكون HEX من 6 خانات مثل ff0000.');
      const gm = (msgSaved[i.guild.id] ||= {});
      gm[key] = { ...(gm[key] || {}) };
      if (text) gm[key].text = text;
      if (color) gm[key].color = color.replace('#', '').toLowerCase();
      saveMsgs();
      const m = getMsg(key, i.guild);
      return i.reply({ content: `✅ تم تعديل **${MSG_DEFAULTS[key].label}**\nالنص: ${m.text}\nاللون: #${m.color}`, ephemeral: true });
    }

    case 'kicklive': {
      await i.deferReply({ ephemeral: true });
      const sub = i.options.getSubcommand();
      const slugs = kkSlugsOf(i.guild);
      if (!slugs.length) return i.editReply('❌ ما في حساب كيك لهذا السيرفر، استخدم `/account add`.');
      const room = i.guild.channels.cache.get(gset(i.guild, 'kick')) || '❌ غير محدد (استخدم /setup)';
      if (sub === 'check') {
        const lines = [];
        for (const slug of slugs) {
          try {
            const d = await fetchKick(slug);
            lines.push(`✅ **${d.nickname}** (${slug}) — لايف هسه: **${d.live ? 'إي' : 'لا'}**`);
          } catch (e) { lines.push(`❌ ${slug}: فشل القراءة (${e.message})`); }
        }
        return i.editReply(`${lines.join('\n')}\nالروم: ${room}`);
      }
      const want = normKK(i.options.getString('username') || '');
      const slug = want ? slugs.find((x) => x === want) : slugs[0];
      if (!slug) return i.editReply(`❌ هذا اليوزر مو ضمن حسابات السيرفر.\nالحسابات: ${slugs.join('، ')}`);
      let data;
      try { data = await fetchKick(slug); }
      catch (e) { return i.editReply(`❌ فشل القراءة: ${e.message}`); }
      await announceKick(data, i.guild, slug);
      return i.editReply(`✅ تم إرسال الإشعار (${slug}).`);
    }

    case 'tiktok': {
      await i.deferReply({ ephemeral: true });
      const sub = i.options.getSubcommand();
      const users = ttUsersOf(i.guild);
      if (!users.length) return i.editReply('❌ ما في حساب تيك توك لهذا السيرفر، استخدم `/account add`.');
      const room = i.guild.channels.cache.get(gset(i.guild, 'tiktok')) || '❌ غير محدد (استخدم /setup)';
      if (sub === 'check') {
        const lines = [];
        for (const u of users) {
          try {
            const d = await fetchTikTok(u);
            lines.push(`✅ **${d.nickname}** (@${u}) — فيديوهات: **${d.videoCount}** | لايف هسه: **${d.live ? 'إي' : 'لا'}**`);
          } catch (e) { lines.push(`❌ @${u}: فشل القراءة (${e.message})`); }
        }
        return i.editReply(`${lines.join('\n')}\nالروم: ${room}`);
      }
      const want = normTT(i.options.getString('username') || '').toLowerCase();
      const ttu = want ? users.find((x) => x.toLowerCase() === want) : users[0];
      if (!ttu) return i.editReply(`❌ هذا اليوزر مو ضمن حسابات السيرفر.\nالحسابات: ${users.map((x) => `@${x}`).join('، ')}`);
      const data = await fetchTikTok(ttu).catch(() => ({}));
      if (sub === 'live') await announceTikTok('live', data, null, i.guild, ttu);
      else {
        const link = i.options.getString('link');
        await announceTikTok('video', data, link && /^https?:\/\//.test(link) ? link : null, i.guild, ttu);
      }
      return i.editReply(`✅ تم إرسال الإشعار (@${ttu}).`);
    }
  }
}

// قائمة الـ /help
client.on(Events.InteractionCreate, async (i) => {
  if (!i.isStringSelectMenu() || i.customId !== 'help_menu' || !i.guild) return;
  const v = i.values[0];
  await i.update(helpView(i.memberPermissions, v === 'home' ? null : v)).catch(() => {});
});

client.on(Events.InteractionCreate, async (i) => {
  if (!i.isChatInputCommand() || !i.guild || X_NAMES.has(i.commandName)) return;
  if (premium.names.has(i.commandName)) {
    try { await premium.handle(i); } catch (e) {
      console.error('premium:', e);
      const m = { content: '❌ صار خطأ، حاول مرة ثانية.', ephemeral: true };
      (i.replied || i.deferred ? i.followUp(m) : i.reply(m)).catch(() => {});
    }
    return;
  }
  try {
    await handleSlash(i);
    if (getCmdCfg(i.guild)[i.commandName]?.autoDel) setTimeout(() => i.deleteReply().catch(() => {}), 5000);
  } catch (e) {
    console.error('slash:', e);
    const m = { content: '❌ صار خطأ، تأكد من صلاحيات البوت وحاول مرة ثانية.', ephemeral: true };
    (i.replied || i.deferred ? i.followUp(m) : i.reply(m)).catch(() => {});
  }
});

client.login(cfg.token);
