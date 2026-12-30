// Geometry of the popup's world map: which dot of the grid in world.js an
// address falls on, and the SVG path that draws the land. Nothing in here
// touches the DOM, so it can be unit-tested in Node.
import { WORLD } from "./world.js";

/** Number of dots across and down. */
export function gridSize(world = WORLD) {
    return { cols: world.rows[0].length, rows: world.rows.length };
}

const clamp = (n, min, max) => Math.min(Math.max(n, min), max);

/**
 * The dot a latitude/longitude falls on, counted from the top-left corner.
 * The map is a plain equirectangular grid: every dot spans the same number
 * of degrees. A latitude beyond the map's top or bottom edge (the polar caps
 * are left out) lands on the nearest row, so the dot is still at the right
 * longitude.
 */
export function cellAt(lat, lng, world = WORLD) {
    const { cols, rows } = gridSize(world);
    const turn = (((lng + 180) % 360) + 360) % 360; // 0 at 180° W, eastwards
    const col = Math.floor((turn / 360) * cols);
    const row = Math.floor(((world.north - lat) / (world.north - world.south)) * rows);
    return { col: clamp(col, 0, cols - 1), row: clamp(row, 0, rows - 1) };
}

export function isLand(col, row, world = WORLD) {
    return world.rows[row]?.[col] === world.land;
}

/**
 * SVG path data with one zero-length line at the centre of every land dot, in
 * units of one dot. Stroked with square line caps, each becomes a square as
 * wide as the stroke.
 */
export function landPath(world = WORLD) {
    const { cols, rows } = gridSize(world);
    let d = "";
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
            if (isLand(col, row, world)) d += `M${col + 0.5} ${row + 0.5}h0`;
        }
    }
    return d;
}
