import { test } from "node:test";
import assert from "node:assert/strict";
import { WORLD } from "../src/world.js";
import { gridSize, cellAt, isLand, landPath } from "../src/worldmap.js";

// A small world to check the arithmetic on: 8 dots of 45° across, 4 dots of
// 30° down, from 60° N to 60° S, with land in the top-left and bottom-right corners.
const TOY = { north: 60, south: -60, land: "#", rows: ["#.......", "........", "........", ".......#"] };

test("the generated world is a full rectangle of land and sea", () => {
    const { cols, rows } = gridSize();
    assert.ok(cols > 0 && rows > 0);
    assert.ok(WORLD.north > WORLD.south);
    for (const row of WORLD.rows) {
        assert.equal(row.length, cols);
        assert.match(row, /^[#.]+$/);
    }
    // Square dots: a dot spans as many degrees down as across.
    assert.equal((WORLD.north - WORLD.south) / rows, 360 / cols);
});

test("places are on the dot they belong to", () => {
    assert.deepEqual(cellAt(59, -179, TOY), { col: 0, row: 0 });
    assert.deepEqual(cellAt(0.1, 0.1, TOY), { col: 4, row: 1 });
    assert.deepEqual(cellAt(-0.1, -0.1, TOY), { col: 3, row: 2 });
    assert.deepEqual(cellAt(-59, 179, TOY), { col: 7, row: 3 });
});

test("a place beyond the map's edge lands on the nearest row, and longitudes wrap", () => {
    assert.deepEqual(cellAt(89, 10, TOY), { col: 4, row: 0 });
    assert.deepEqual(cellAt(-89, 10, TOY), { col: 4, row: 3 });
    assert.deepEqual(cellAt(-60, 10, TOY), { col: 4, row: 3 });
    assert.deepEqual(cellAt(0.1, 180, TOY), { col: 0, row: 1 });
    assert.deepEqual(cellAt(0.1, 190, TOY), cellAt(0.1, -170, TOY));
});

test("known places are land or sea on the real map", () => {
    const at = (lat, lng) => { const { col, row } = cellAt(lat, lng); return isLand(col, row); };
    assert.ok(at(39.7, -104.9), "Denver");
    assert.ok(at(55.8, 37.6), "Moscow");
    assert.ok(at(-23.7, 133.9), "Alice Springs");
    assert.ok(at(-15.8, -47.9), "Brasília");
    assert.ok(!at(0, -150), "the middle of the Pacific");
    assert.ok(!at(30, -40), "the middle of the Atlantic");
});

test("landPath draws one dot per land cell, at its centre", () => {
    assert.equal(landPath(TOY), "M0.5 0.5h0M7.5 3.5h0");
    const land = WORLD.rows.join("").split(WORLD.land).length - 1;
    assert.equal(landPath().split("M").length - 1, land);
});
