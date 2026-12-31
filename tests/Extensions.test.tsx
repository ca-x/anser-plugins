import { expect, open, test } from "nsh/test";
import { catalog, createRegistry } from "./addons/registry";
import { baseNetwork, channel, chinesePreferences, endpoints, inboxItem, login, origin, page } from "./tests/fixtures";
import activate from "./addons/statistics/Statistics";

import blink1 from "./addons/blink1/Blink1";
import activateLazycat from "./addons/lazycat/Lazycat";
import palette from "./addons/palette/Palette";
import reader from "./addons/reader/Reader";
import draft from "./addons/draft/Draft";
import questions from "./addons/questions/Questions";
import player from "./addons/player/Player";

test("Blink(1) extension exposes server fields only, never the local USB controls", () => {
  const registry = createRegistry();
  const remove = blink1(registry.api);
  const fields = registry.get("blink1")!;
  expect(Object.keys(fields)).toEqual(["Blink1Fields"]);
  remove();
  const withLocal = { ...fields, LocalBlink1: () => null };
  expect(() => registry.api.register("blink1", withLocal)).toThrow();
  expect(!!registry.get("blink1")).toBe(false);
});

test("OTA statistics registers once, only sees flags and unregisters cleanly", () => {
  const registry = createRegistry();
  const message = { id: 1, created_at: 1, title: "private", body: "private", format: "text" as const,
    audio_path: "private", interaction_status: "pending" as const };
  const remove = activate(registry.api);
  expect(!!registry.get("statistics")).toBe(true);
  let duplicate = false;
  try { activate(registry.api); } catch { duplicate = true; }
  expect(duplicate).toBe(true);
  expect(registry.summarize([message, { ...message, read_at: 1, starred: true }])).toEqual({
    unread: 1, pending: 2, starred: 1, voice: 2,
  });
  remove();
  expect(!!registry.get("statistics")).toBe(false);
  let seen = "";
  registry.api.register("statistics", { summarize(flags) { seen = Object.keys(flags[0]).sort().join(); throw new Error("broken"); } });
  remove();
  expect(registry.summarize([message]) == null).toBe(true);
  expect(seen).toBe("pending,starred,unread,voice");
});

test("OTA all official extension entries register independently and release only their own slot", () => {
  const registry = createRegistry();
  const entries = { statistics: activate, blink1, lazycat: activateLazycat, palette, reader, draft, questions, player };
  expect(Object.keys(entries).sort()).toEqual([...catalog].sort());
  const disposers = catalog.map(key => entries[key](registry.api));
  expect(catalog.every(key => !!registry.get(key))).toBe(true);
  let rejected = 0;
  for (const name of ["unknown", "__proto__", "toString"]) {
    try { registry.api.register(name as "statistics", { summarize: () => { throw new Error(); } }); }
    catch { rejected++; }
  }
  expect(rejected).toBe(3);
  for (const [i, dispose] of disposers.entries()) {
    dispose();
    expect(catalog.filter(key => !!registry.get(key))).toEqual(catalog.slice(i + 1));
  }
});

const lazycat = {
  ...channel,
  id: "lazycat",
  display_name: "LazyCat",
  can_manage: true,
  config_schema: {
    properties: { user_id: { type: "string" }, device_id: { type: "string" } },
    required: ["device_id", "user_id"],
  },
};
const discovered = {
  user_id: "box-owner",
  max_selection: 16,
  devices: [
    { device_id: "mobile", name: "随身手机", online: true },
    { device_id: "laptop", name: "书房电脑", online: false },
  ],
};
const lazycatAccount = {
  id: "cat-a1",
  name: "个人设备",
  channel: "lazycat",
  enabled: true,
};

test("chooses discovered LazyCat devices on creation and preserves or replaces the saved destination", async () => {
  let saved: typeof lazycatAccount | undefined;
  let discoveries = 0;
  const updates: Record<string, unknown>[] = [];
  const app = await open("./WithExtensions.tsx", {
    storage: chinesePreferences,
    platform: "linux",
    width: 1120,
    height: 1080,
    network: {
      ...baseNetwork(),
      [`${endpoints}/channels`]: { body: page([lazycat]) },
      [`${endpoints}/channels/lazycat/devices`]: () => {
        discoveries++;
        if (discoveries === 1)
          return {
            status: 403,
            body: {
              code: "lazycat_identity_required",
              message: "needs platform identity",
            },
          };
        if (discoveries === 2)
          return { body: { user_id: "box-owner", devices: [] } };
        return { body: discovered };
      },
      [`${endpoints}/channels/lazycat/devices?account_id=cat-a1`]: {
        body: { ...discovered, configured_device_ids: ["mobile", "laptop"] },
      },
      [`${endpoints}/accounts`]: () => ({ body: page(saved ? [saved] : []) }),
      [`POST ${endpoints}/accounts`]: ({ body }) => {
        const data = JSON.parse(body ?? "{}");
        expect(data.config).toEqual({
          user_id: "box-owner",
          device_ids: ["mobile", "laptop"],
        });
        saved = lazycatAccount;
        return { status: 201, body: saved };
      },
      [`PUT ${endpoints}/accounts/cat-a1`]: ({ body }) => {
        const data = JSON.parse(body ?? "{}");
        updates.push(data);
        saved = { ...lazycatAccount, name: data.name };
        return { body: saved };
      },
    },
  });
  await login(app);
  await app.press("role:button[渠道账号]");
  await app.press("添加账号");
  await app.type("label:账号名称", "个人设备");
  await app.press("label:渠道");
  await app.press("懒猫微服通知");
  await app.waitFor("请从懒猫微服打开雁字，为当前登录的懒猫用户选择设备。");
  expect(app.enabled("保存账号")).toBe(false);
  expect(app.shows("使用 JSON 编辑配置")).toBe(false);
  await app.press("刷新设备");
  await app.waitFor("当前懒猫用户还没有已注册的设备。");
  await app.press("刷新设备");
  await app.waitFor("正在查找设备…", { state: "gone" });
  expect(app.enabled("保存账号")).toBe(false);
  await app.press("随身手机 · 在线");
  await app.press("书房电脑 · 离线");
  await app.press("保存账号");
  await app.waitFor("个人设备");
  await app.press("查看");
  await app.clear("label:账号名称");
  await app.type("label:账号名称", "办公提醒");
  await app.press("保存账号");
  await app.waitFor("办公提醒");
  expect("config" in updates[0]).toBe(false);
  expect(discoveries).toBe(3);
  await app.press("查看");
  await app.press("更换接收设备");
  await app.waitFor("正在查找设备…", { state: "gone" });
  await app.waitFor("已选 2 台 · 最多 16 台");
  await app.press("随身手机 · 在线");
  await app.press("保存账号");
  await app.waitFor("办公提醒");
  expect(updates[1].config).toEqual({
    user_id: "box-owner",
    device_id: "laptop",
  });
});

test("uses a LazyCat device picker for a subscription recipient override", async () => {
  let subscription: Record<string, unknown> | undefined;
  let owner = "box-owner";
  const app = await open("./WithExtensions.tsx", {
    platform: "linux",
    storage: chinesePreferences,
    width: 1120,
    height: 1080,
    network: {
      ...baseNetwork(),
      [`${endpoints}/accounts`]: { body: page([lazycatAccount]) },
      [`${endpoints}/channels/lazycat/devices`]: () => ({
        body: { ...discovered, user_id: owner },
      }),
      [`${endpoints}/topics/ops/subscriptions`]: () => ({
        body: page(subscription ? [{ id: "sub1", ...subscription }] : []),
      }),
      [`POST ${endpoints}/topics/ops/subscriptions`]: ({ body }) => {
        subscription = JSON.parse(body ?? "{}");
        return { status: 201, body: { id: "sub1", ...subscription } };
      },
    },
  });
  await login(app);
  await app.press("role:button[主题]");
  await app.waitFor("ops");
  await app.press("查看");
  await app.press("添加订阅");
  await app.press("label:专属账号");
  await app.press("个人设备");
  await app.waitFor("使用账号的接收设备");
  expect(app.shows("label:接收目标（可选 JSON）")).toBe(false);
  await app.press("书房电脑 · 离线");
  owner = "other-owner";
  await app.press("刷新设备");
  await app.waitFor("所选设备已不在当前列表，请重新选择接收目标。");
  expect(app.enabled("保存订阅")).toBe(false);
  await app.press("书房电脑 · 离线");
  await app.type("label:主题密码", "fixture");
  await app.press("保存订阅");
  await app.waitFor("退订");
  expect(subscription?.target).toEqual({
    user_id: "other-owner",
    device_id: "laptop",
  });
});

test("hands only newly received, same-server voice notifications to playback", async () => {
  const audioPath = (character: string) => `/v1/speech/audio/${character.repeat(43)}.mp3`;
  const previous = { ...inboxItem, title: "Earlier speech", audio_path: audioPath("a") };
  const outside = { ...inboxItem, id: 2, title: "Outside speech", audio_path: "https://outside.test/audio.mp3" };
  const next = { ...inboxItem, id: 3, title: "New speech", audio_path: audioPath("b") };
  let delivered = false;
  const app = await open("./WithExtensions.tsx", {
    platform: "linux",
    locale: "zh-CN",
    network: {
      ...baseNetwork(),
      [`${endpoints}/inbox`]: { body: page([previous], "1") },
      [`${endpoints}/inbox?*`]: () => {
        if (delivered) return { body: page([], "3") };
        delivered = true;
        return { body: page([outside, next], "3") };
      },
    },
  });
  await login(app);
  await app.waitFor("id:speech-playing");
  await app.waitFor("New speech");
  const path = origin + audioPath("b");
  expect(app.audio().filter((call) => call.command === "open").map((call) => call.src)).toEqual([path]);
  await app.press("role:button[暂停]");
  await app.waitFor("id:speech-paused");
  await app.press("role:button[1×]");
  await app.waitFor("role:button[1.25×]");
  await app.press("role:button[继续播放]");
  await app.waitFor("id:speech-playing");
  await app.press("role:button[停止播放]");
  expect(app.audio().some((call) => call.command === "close" && call.src === path)).toBe(true);
});

test("filters AI questions and submits only visible native form fields", async () => {
  const app = await open("./WithExtensions.tsx", {
    storage: chinesePreferences, platform: "linux", width: 390,
    network: {
      ...baseNetwork(),
      [`${endpoints}/inbox`]: { body: page([{ ...inboxItem, interaction_id: "q", interaction_status: "pending" }], "1") },
      [`${endpoints}/inbox?*`]: { body: page([], "1") },
      [`POST ${endpoints}/inbox/1/read`]: { status: 204 },
      [`${endpoints}/inbox/1/interaction`]: { body: {
        id: "q", task_id:"0123456789", status: "pending", expires_at: 1893459600000, reply: null,
        form: { buttons: [], input:null, select:null, jsonforms: {schema:{required:["reason"], properties:{
          reason:{type:"string",title:"审批说明"}, hidden:{type:"string",title:"隐藏说明",showIf:{field:"reason",equals:"other"}},
          confirm:{type:"boolean",title:"允许发布"}
        }}} },
      }},
      [`POST ${endpoints}/inbox/1/interaction`]: ({ body }) => {
        const reply = JSON.parse(body ?? "{}");
        expect(reply).toEqual({kind:"form",data:{reason:"ready",confirm:false}});
        return {body:{id:"q",status:"answered",reply,expires_at:1893459600000}};
      },
    },
  });
  await login(app);
  await app.waitFor("收件箱 (1)");
  await app.press("收件箱 (1)");
  await app.waitFor("Incoming test");
  await app.press("id:filter-pending");
  await app.press("id:inbox-item-1");
  await app.waitFor("提交回复");
  expect(app.shows("隐藏说明")).toBe(false);
  await app.type("id:question-reason", "ready");
  await app.press("提交回复");
  await app.waitFor("回复已提交。");
});

test("reader renders Markdown instead of raw markup", async () => {
  const changes = { revision: 8, more: false, reset: false, items: [] };
  const app = await open("./WithExtensions.tsx", {
    platform: "linux", locale: "zh-CN", width: 1120, height: 760,
    network: {
      ...baseNetwork(),
      [`${endpoints}/inbox`]: { body: { ...page([{ ...inboxItem, format: "markdown", body: "**Hello Alice**" }], "1"), changes } },
      [`${endpoints}/inbox?*`]: { body: { ...page([], "1"), changes } },
      [`POST ${endpoints}/inbox/1/read`]: { status: 204 },
      [`POST ${endpoints}/inbox/state`]: { status: 204 },
    },
  });
  await login(app);
  await app.press("收件箱 (1)");
  await app.press("id:inbox-item-1");
  await app.waitFor("Hello Alice");
  expect(app.shows("**Hello Alice**")).toBe(false);
});
