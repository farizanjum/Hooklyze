import { mkdir, writeFile } from "node:fs/promises";
import { getFilms, summarizeFilm } from "../server/catalog.mjs";

const films = getFilms();
const dir = new URL("../dist/gallery/", import.meta.url);
await mkdir(dir, { recursive: true });
await Promise.all(films.map(film => {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(film.id) || film.id === "index")
    throw new Error("Invalid film ID " + film.id);
  return writeFile(new URL(film.id + ".json", dir), JSON.stringify(film));
}));
await writeFile(new URL("index.json", dir), JSON.stringify(films.map(summarizeFilm)));
console.log("Exported " + films.length + " film cards and details.");
