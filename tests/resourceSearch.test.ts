import { describe, expect, it } from "vitest";
import { resourceSearch, suggestedSearches } from "../src/resourceSearch";

describe("library action search", () => {
  it.each([
    ["开门", "木门开合"], ["open door", "门锁开启"], ["walking", "碎石脚步"],
    ["点击", "界面确认"], ["硬币", "Coin Pickup"], ["挥剑", "快速挥动"], ["捡钱","金币拾取"], ["开宝箱","宝箱开启"],
    ["收集路上的金币","Coin Pickup"], ["open the chest","宝箱开启"], ["pick up money","金币拾取"],
  ])("finds %s by action", (query, name) => {
    expect(resourceSearch(query)([name], "")).toBeGreaterThan(0);
  });
  it("suggests a related action for a longer unsuccessful query", () => {
    expect(suggestedSearches("我想要硬币掉下来的声音",false)[0]).toBe("硬币");
    expect(suggestedSearches("a sharp sword swing",true)[0]).toBe("sword swing");
  });
  it("ranks named actions ahead of incidental descriptions", () => {
    const rank = resourceSearch("硬币");
    expect(rank(["金币拾取"], "")).toBeGreaterThan(rank(["薄金属"], "可以模拟硬币"));
    expect(rank(["木门开合"], "")).toBe(0);
    expect(resourceSearch("开门")(["Achievement Unlock"], "")).toBe(0);
    expect(resourceSearch("开门")(["齿轮列运转"], "门锁与机关")).toBe(0);
    expect(suggestedSearches("捡钱",false)).toEqual(["硬币"]);
  });
});
