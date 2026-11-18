export const CATEGORIES = [
  { name: "Highly Suitable", className: "cat-high", range: "Score 78–100%, not overqualified" },
  { name: "Suitable", className: "cat-suitable", range: "Score 51–77%" },
  { name: "Moderate", className: "cat-moderate", range: "Score 41–50%, or missing half the must-haves" },
  { name: "Not Suitable", className: "cat-not", range: "40% or under, or missing a deal-breaker" },
];

export const CRITERIA = [
  { key: "skills", label: "Skills" },
  { key: "experience", label: "Experience" },
  { key: "education", label: "Education & certifications" },
  { key: "fit", label: "Role fit" },
];

export function categoryClass(name) {
  return CATEGORIES.find((c) => c.name === name)?.className || "cat-error";
}

export function categoryRank(result) {
  if (result.status !== "ok") return CATEGORIES.length;
  return CATEGORIES.findIndex((c) => c.name === result.category);
}

// the shortlist order: category, then candidates at the role's level before overqualified ones, then score
export function sortResults(results) {
  return [...results].sort(
    (a, b) =>
      categoryRank(a) - categoryRank(b) ||
      Number(!!a.overqualified) - Number(!!b.overqualified) ||
      (b.score ?? -1) - (a.score ?? -1)
  );
}
