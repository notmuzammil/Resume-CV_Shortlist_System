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

// the shortlist order: score only, highest first (equal scores keep their upload order; failed screenings last)
export function sortResults(results) {
  const score = (r) => (r.status === "ok" ? r.score ?? -1 : -1);
  return [...results].sort((a, b) => score(b) - score(a));
}
