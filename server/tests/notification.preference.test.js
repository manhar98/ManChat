const test = require("node:test");
const assert = require("node:assert/strict");
const {
  types,
  parseSettings,
  effectiveSettings,
  permits,
  createPreferenceGate,
} = require("../services/notificationPreference");
const a = "a".repeat(24),
  b = "b".repeat(24),
  g = "c".repeat(24),
  m = "d".repeat(24);
test("default on", () =>
  assert.deepEqual(
    Object.values(effectiveSettings(null)),
    Array(7).fill(true),
  ));
test("each category independent", () => {
  for (const type of types) {
    const row = { [type]: false };
    for (const k of types) assert.equal(permits(row, k), k !== type);
  }
});
test("strict settings validation", () => {
  for (const v of [
    { user: a },
    { voice_call: "false" },
    [],
    {},
    JSON.parse('{"__proto__":true}'),
  ])
    assert.throws(() => parseSettings(v));
  assert.deepEqual(parseSettings({ voice_call: false }), { voice_call: false });
});
test("group mute all group categories and missed call", () => {
  for (const t of types)
    assert.equal(permits({ mutedGroups: [g] }, t, g), false);
  assert(permits({ mutedGroups: [g] }, "personal_message"));
  assert(permits({ mutedGroups: [g] }, "group_message", m));
});
test("gate scoped to recipient", async () => {
  const gate = createPreferenceGate({
    findOne(q) {
      assert.deepEqual(q, { user: b });
      return { lean: async () => ({ voice_call: false }) };
    },
  });
  assert.equal(await gate(b, "voice_call"), false);
  assert.equal(await gate("bad", "voice_call"), false);
});
test("database failure prevents delivery", async () => {
  const gate = createPreferenceGate({
    findOne() {
      return {
        lean: async () => {
          throw Error("db");
        },
      };
    },
  });
  await assert.rejects(gate(b, "voice_call"));
});
const query = (x) => ({
  select() {
    return this;
  },
  lean: async () => x,
});
for (const [file, factory, type, group] of [
  [
    "personalMessageNotification",
    "createPersonalNotifier",
    "personal_message",
    null,
  ],
  ["groupMessageNotification", "createGroupNotifier", "group_message", g],
  ["voiceCallNotification", "createVoiceNotifier", "group_voice_call", g],
  ["videoCallNotification", "createVideoNotifier", "group_video_call", g],
  ["missedCallNotification", "createMissedNotifier", "missed_call", g],
])
  test(`${type} preference suppresses push but retains history`, async () => {
    let count = 0,
      checked = 0;
    const members = [a, b].map((user) => ({ user, joinedAt: new Date(0) }));
    const notify = require("../services/" + file)[factory]({
      User: { find: () => query([{ _id: a }, { _id: b }]) },
      Group: { findOne: () => query({ members }), exists: async () => true },
      Notification: {
        init: async () => {},
        create: async () => {
          count++;
        },
      },
      getPush: () => {
        throw Error("must not dispatch");
      },
      canPush: async (u, t, gr) => {
        assert.equal(u, b);
        assert.equal(t, type);
        assert.equal(gr ?? null, group);
        checked++;
        return false;
      },
    });
    await notify({
      _id: m,
      callId: m,
      sender: a,
      receiver: b,
      recipient: b,
      group,
      createdAt: new Date(1000),
      isRinging: () => true,
      isMissed: () => true,
    });
    assert.equal(count, 1);
    assert.equal(checked, 1);
  });
