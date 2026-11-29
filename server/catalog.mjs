import { statSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { readArchiveSources, sourceNames } from "./techniques.mjs";

const dataFiles = sourceNames.map(
  (name) => new URL("../data/" + name, import.meta.url),
);
let cache;

function readArchive() {
  const stats = dataFiles.map((file) =>
    statSync(file, { throwIfNoEntry: false }),
  );
  const version = stats
    .map((s) => (s ? [s.mtimeMs, s.size].join("/") : "-"))
    .join(";");
  if (cache?.version === version) return cache;
  const { films: records } = readArchiveSources(undefined, { optionalCatalog: true });
  const byId = new Map(records.map(film => [film.id, film]));
  cache = { version, records, byId };
  return cache;
}

export function getFilms() {
  return readArchive().records;
}

export function summarizeFilm(film) {
  const {
    id,
    company,
    launch,
    line,
    pattern,
    sector,
    views,
    duration,
    poster,
    video,
    platform,
    scores,
    gradingMethod,
    scoringVersion,
    scoreSource,
    reviewModel,
    scoreNote,
    openingStatus,
    language,
    terms,
  } = film;
  const cardNote =
    film.cardNote ||
    (gradingMethod === "unscored" ? scoreNote : film.fix || film.reasons?.[0]);
  return {
    id,
    company,
    launch,
    line,
    pattern,
    sector,
    views,
    duration,
    poster,
    video,
    platform,
    scores,
    gradingMethod,
    scoringVersion,
    scoreSource,
    reviewModel,
    scoreNote,
    openingStatus,
    language,
    terms,
    cardNote,
    ...(film.techniques?.length ? { techniqueLabels: film.techniques.map(t => t.label) } : {}),
  };
}

function send(res, req, body, status = 200, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    ...headers,
  });
  res.end(req.method === "HEAD" ? undefined : body);
}
export function handleFilmRead(req, res, pathname) {
  if (!["GET", "HEAD"].includes(req.method)) {
    return send(
      res,
      req,
      Buffer.from('{"error":"Use GET to read the films."}'),
      405,
      { Allow: "GET, HEAD" },
    );
  }
  const archive = readArchive();
  if (pathname !== "/api/films") {
    const film = archive.byId.get(pathname.slice("/api/films/".length));
    if (!film)
      return send(
        res,
        req,
        Buffer.from('{"error":"That film was not found."}'),
        404,
      );
    return send(res, req, Buffer.from(JSON.stringify(film)), 200, {
      "Cache-Control": "no-cache",
    });
  }
  if (!archive.index) {
    const body = Buffer.from(JSON.stringify(archive.records.map(summarizeFilm)));
    archive.index = {
      body,
      compressed: gzipSync(body),
      etag:
        'W/"' +
        createHash("sha256").update(body).digest("hex").slice(0, 24) +
        '"',
    };
  }
  const { body, compressed, etag } = archive.index;
  const headers = {
    ETag: etag,
    Vary: "Accept-Encoding",
    "Cache-Control": "no-cache",
  };
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  const gzip = (req.headers["accept-encoding"] || "")
    .split(",")
    .some((entry) => {
      const [name, quality] = entry.trim().split(";");
      return (
        name === "gzip" &&
        (!quality || Number(quality.trim().replace(/^q=/, "")) > 0)
      );
    });
  if (gzip) headers["Content-Encoding"] = "gzip";
  return send(res, req, gzip ? compressed : body, 200, headers);
}
