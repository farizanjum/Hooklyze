export const rubric = [
  [
    "Stranger clarity",
    "Could someone seeing this cold tell you what just happened?",
    "The line leans on missing context.",
    "A stranger can follow the scene on the first listen.",
  ],
  [
    "Stakes on screen",
    "What could somebody win, lose, or mess up?",
    "The outcome barely changes anything.",
    "You can name who cares and what is on the line.",
  ],
  [
    "Claim specificity",
    "Is there a detail you could picture or check?",
    "A broad promise could belong to anyone.",
    "A concrete detail gives the claim teeth.",
  ],
  [
    "Curiosity gap",
    "What do you want the next shot to answer?",
    "There is little left to wonder about.",
    "The opening leaves a precise question hanging.",
  ],
  [
    "Pattern self-awareness",
    "Does this kind of opening fit the story?",
    "The familiar setup feels interchangeable.",
    "The choice of setup does real work for this story.",
  ],
  [
    "Payoff",
    "What does the line give the viewer a reason to wait for?",
    "The promised reward is hard to name.",
    "The words set up a specific reveal the film can deliver.",
  ],
];

export const clock = (seconds = 0) => {
  const s = Math.max(0, Math.floor(seconds));
  return [Math.floor(s / 60), s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
};
export const compact = (n) =>
  new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
const dateFormat = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export const date = (day) => {
  const stamp = Date.parse(day);
  return Number.isFinite(stamp) ? dateFormat.format(stamp) : "";
};
