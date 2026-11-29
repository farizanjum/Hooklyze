import { useEffect, useState } from "react";

async function readJson(path, signal) {
  const response = await fetch(path, { signal });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Error(data.error || "The film library didn’t load.");
  }
  return response.json();
}

export function useFilmLibrary(filmId) {
  const [films, setFilms] = useState([]);
  const [selected, setSelected] = useState(null);
  const [listError, setListError] = useState("");
  const [detailError, setDetailError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setListError("");
    readJson("/api/films", controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setFilms(data);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setListError(error.message);
      });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    if (!filmId) return;
    const controller = new AbortController();
    setDetailError(null);
    readJson("/api/films/" + encodeURIComponent(filmId), controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setSelected(data);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setDetailError({ id: filmId, message: error.message });
      });
    return () => controller.abort();
  }, [filmId, attempt]);
  return {
    films,
    selected: selected?.id === filmId ? selected : null,
    issue: listError || (detailError?.id === filmId ? detailError.message : ""),
    retry: () => setAttempt((previous) => previous + 1),
  };
}
