// Development speed (#314): a player given a speed has each rise of his current ability, which the probe makes as the
// game would, count that many times once the app reads him, up to his potential; a fall is left alone, and so is a
// rise back up to what he had; at Normal a rise stays as it came. The app reads a player once a day of the game, and
// again at once when he is given a speed, which the test uses in place of the game's next day. Then the Squad tab of his
// club: Development speed after the freezing boxes, its (i), a speed picked for the team tagging every row and counted
// on the line under the buttons, Normal taking it away; and his profile's Development tab with the select at its head.
// What the probe changed is written back, and every speed taken away.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SHOWN, VIS, sleep } from "../lib/app.mjs";
import { topClubs } from "../lib/witness.mjs";

export const name = "development";
export const writes = true;

/** Long enough for the app's hold, every 2 s, to have read the player since he was given a speed. */
const HOLD = 4500;

/** Picks `value` in the select `select` (an expression), as a click on an option would. */
const pick = (app, select, value) =>
  app.js(`(() => {
    const select = ${select};
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, ${JSON.stringify(String(value))});
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);

export async function run({ app, report, probe }) {
  // A first-team player with room to grow, of the best known clubs no human manages.
  let club = null;
  let team = null;
  let player = null;
  for (const candidate of await topClubs(app, 10)) {
    const squads = await app.must("club_squads", { uid: candidate.uid });
    const first = squads.find((t) => t.clubUid === candidate.uid && t.index === 0);
    const grows = first?.players.find(
      (p) => p.playsHere && p.potentialAbility - p.currentAbility >= 10 && p.currentAbility <= 180,
    );
    if (grows) {
      [club, team, player] = [candidate, first, grows];
      break;
    }
  }
  if (!player) {
    report.skip("development speed", "no first-team player with room to grow");
    return;
  }
  const field = "current_ability";
  const read = () => probe.get("player", player.uid, [field])[field];
  const original = read();
  report.note(`witness: ${player.name} (${player.uid}) of ${club.name}, CA ${original}, PA ${player.potentialAbility}`);
  const again = async () => {
    await app.must("set_development_speed", { uids: [player.uid], speed: 5 });
    await sleep(HOLD);
    return read();
  };
  try {
    report.check("gives him a speed", (await app.must("set_development_speed", { uids: [player.uid], speed: 5 })) === 1);
    const speeds = await app.must("development_speeds", { uids: [player.uid] });
    report.check("lists his speed", speeds[player.uid] === 5, JSON.stringify(speeds));
    const file = join(app.folder, "data", "frozen.json");
    report.check(
      "remembers it in frozen.json",
      existsSync(file) && JSON.stringify(JSON.parse(readFileSync(file, "utf8"))).includes(`"${player.uid}":5`),
    );
    await sleep(HOLD);
    report.check("the first read writes nothing", read() === original, `reads ${read()}`);

    probe.set("player", player.uid, field, original + 1);
    const sped = await again();
    report.check("a rise of 1 counts 5 times", sped === original + 5, `raised to ${original + 1}, reads ${sped}`);
    probe.set("player", player.uid, field, original + 3);
    const fell = await again();
    report.check("a fall is left alone", fell === original + 3, `reads ${fell}`);
    probe.set("player", player.uid, field, original + 5);
    const back = await again();
    report.check("a rise back up to where he was counts nothing more", back === original + 5, `reads ${back}`);

    await app.must("set_development_speed", { uids: [player.uid], speed: 1 });
    report.check("Normal takes the speed away", Object.keys(await app.must("development_speeds", { uids: [player.uid] })).length === 0);
    probe.set("player", player.uid, field, original + 6);
    await sleep(HOLD);
    report.check("then a rise stays as it came", read() === original + 6, `reads ${read()}`);
  } finally {
    await app.invoke("set_development_speed", { uids: [player.uid], speed: 1 });
    probe.set("player", player.uid, field, original);
    report.check("current ability written back", read() === original);
  }

  await throughTheSquad({ app, report, club, team, player });
}

/**
 * The Squad tab of the club, on its first team: Development speed after the boxes that freeze, its (i), ×3 picked
 * (every row tagged, the line counting the players), his Development tab showing ×3, and Normal taking it away.
 */
async function throughTheSquad({ app, report, club, team, player }) {
  const uids = team.players.map((p) => p.uid);
  try {
    await app.openClub(club.name, club.uid);
    await app.click(
      `[...document.querySelectorAll(".profile-tabs [role=tab]")].filter(${SHOWN}).find((t) => t.textContent.trim() === "Squad")`,
      "the Squad tab",
    );
    const tab = `${VIS}(".squad-tab")`;
    const label = `${tab}?.querySelector(".squad-freezes label.development-speed")`;
    const select = `${label}?.querySelector("select")`;
    await app.waitFor(`${select} && !${select}.disabled`, "Development speed", 30000);
    report.check(
      "the Squad tab has Development speed after the boxes that freeze",
      await app.js(`${label}.previousElementSibling?.matches(".info-tip") && ${label}.textContent.startsWith("Development speed")`),
    );
    const options = await app.js(`[...${select}.options].map((o) => o.textContent)`);
    report.check("it offers Normal, ×2, ×3, ×5 and ×10", options.join(" ") === "Normal ×2 ×3 ×5 ×10", options.join(" "));
    const info = await app.js(`${label}.nextElementSibling?.querySelector("button")?.getAttribute("aria-label")`);
    report.check("an (i) after it says how it works", info === "How does development speed work?", info);

    const result = `${tab}.querySelector(".squad-result p")`;
    await pick(app, select, 3);
    await app.waitFor(`${result}?.textContent.startsWith("Development speed ×3")`, "the line under the buttons", 30000);
    const line = await app.js(`${result}.textContent`);
    report.check("×3 for the team, the line counts the players", line === `Development speed ×3 for ${uids.length} players`, line);
    const speeds = await app.must("development_speeds", { uids });
    report.check("every player of the team has ×3", uids.every((uid) => speeds[uid] === 3), `${Object.keys(speeds).length} of ${uids.length}`);
    await app.waitFor(`[...${tab}.querySelectorAll(".squad-grid .tag")].filter((t) => t.textContent === "×3").length > 0`, "the rows' tags", 10000).catch(() => {});
    const tags = await app.js(`[...${tab}.querySelectorAll(".squad-grid .tag")].filter((t) => t.textContent === "×3").length`);
    report.check("the rows are tagged ×3", tags === uids.length, `${tags} of ${uids.length}`);
    await app.shot("development-squad");

    // His profile's Development tab, from his name in the squad.
    const name = `[...${tab}.querySelectorAll(".squad-grid .squad-name button.name-link")].find((b) => b.textContent === ${JSON.stringify(player.name)})`;
    await app.click(name, player.name);
    const popup = `document.querySelector(".modal-backdrop .profile.popup")`;
    await app.waitFor(`${popup}?.querySelector(".profile-tabs [role=tab]")`, "his profile", 20000);
    await app.click(`[...${popup}.querySelectorAll(".profile-tabs [role=tab]")].find((t) => t.textContent.trim() === "Development")`, "the Development tab");
    const own = `${popup}.querySelector(".development-line select")`;
    await app.waitFor(`${own} && ${own}.value === "3"`, "his speed", 20000).catch(() => {});
    report.check("his Development tab shows ×3 at its head", (await app.js(`${own}?.value`)) === "3");
    await app.press("Escape");
    await sleep(400);

    await pick(app, select, 1);
    await app.waitFor(`${result}?.textContent.startsWith("Normal development")`, "the line under the buttons", 30000);
    report.check("Normal gives the team back the game's pace", (await app.js(`${result}.textContent`)) === `Normal development for ${uids.length} players`);
    const left = await app.must("development_speeds", { uids });
    report.check("no player of the team has a speed left", Object.keys(left).length === 0, JSON.stringify(left).slice(0, 80));
  } finally {
    await app.invoke("set_development_speed", { uids, speed: 1 });
  }
}
