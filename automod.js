// automod.js - ينشئ قواعد AutoMod عن طريق الـ API (تحسب للبوت لشارة "Uses AutoMod")
const {
  AutoModerationRuleEventType,
  AutoModerationRuleTriggerType,
  AutoModerationActionType,
  PermissionFlagsBits,
} = require('discord.js');

const PREFIX = 'hso | '; // بادئة تميز قواعد البوت

// قواعد الكلمات المفتاحية (ديسكورد يسمح بـ 6 قواعد كلمات لكل سيرفر)
const KEYWORD_RULES = [
  { name: 'منع الروابط', words: ['*http://*', '*https://*', '*www.*'] },
  { name: 'منع دعوات ديسكورد', words: ['*discord.gg/*', '*discord.com/invite/*', '*discordapp.com/invite/*'] },
  { name: 'منع السب', words: ['*كس امك*', '*عير*', '*منيوك*', '*قحبة*'] },
  { name: 'منع @everyone للأعضاء', words: ['*@everyone*', '*@here*'] },
  { name: 'منع سبام الاسكام', words: ['*free nitro*', '*nitro free*', '*steam gift*', '*giveaway nitro*'] },
  { name: 'منع روابط الاختصار', words: ['*bit.ly/*', '*tinyurl.com/*', '*t.co/*', '*cutt.ly/*'] },
];

// يرجع كم قاعدة أنشأ + أخطاء
async function setupAutomod(guild, { timeoutSec = 0, alertChannelId = null, replace = true } = {}) {
  const me = guild.members.me || (await guild.members.fetchMe());
  if (!me.permissions.has(PermissionFlagsBits.ManageGuild)) {
    return { created: 0, skipped: 0, errors: ['البوت ما عنده صلاحية Manage Server'] };
  }

  const existing = await guild.autoModerationRules.fetch().catch(() => null);
  let created = 0, skipped = 0;
  const errors = [];

  const actions = () => {
    const a = [{ type: AutoModerationActionType.BlockMessage }];
    if (alertChannelId) a.push({ type: AutoModerationActionType.SendAlertMessage, metadata: { channel: alertChannelId } });
    if (timeoutSec > 0) a.push({ type: AutoModerationActionType.Timeout, metadata: { durationSeconds: timeoutSec } });
    return a;
  };

  const make = async (name, trigger, triggerMetadata) => {
    const full = PREFIX + name;
    const old = existing?.find((r) => r.name === full && r.creatorId === guild.client.user.id);
    if (old) {
      if (!replace) { skipped++; return; }
      await old.delete('hso automod setup').catch(() => {});
    }
    try {
      await guild.autoModerationRules.create({
        name: full,
        eventType: AutoModerationRuleEventType.MessageSend,
        triggerType: trigger,
        triggerMetadata,
        actions: actions(),
        enabled: true,
        exemptRoles: [],
        reason: 'hso automod setup',
      });
      created++;
    } catch (e) {
      errors.push(`${name}: ${e.message}`);
    }
  };

  for (const r of KEYWORD_RULES) {
    await make(r.name, AutoModerationRuleTriggerType.Keyword, { keywordFilter: r.words });
  }
  // سبام منشنات (قاعدة واحدة لكل سيرفر)
  await make('منع سبام المنشن', AutoModerationRuleTriggerType.MentionSpam, { mentionTotalLimit: 6 });
  // سبام عام (قاعدة واحدة لكل سيرفر)
  await make('منع السبام', AutoModerationRuleTriggerType.Spam, {});

  return { created, skipped, errors };
}

async function removeAutomod(guild) {
  const rules = await guild.autoModerationRules.fetch().catch(() => null);
  if (!rules) return 0;
  let n = 0;
  for (const r of rules.values()) {
    if (r.creatorId === guild.client.user.id && r.name.startsWith(PREFIX)) {
      await r.delete('hso automod remove').then(() => n++).catch(() => {});
    }
  }
  return n;
}

module.exports = { setupAutomod, removeAutomod };
