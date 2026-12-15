/** Practice uses only the report in the current browser. Scenarios select examples, not verdicts. */
export function practiceChecks(scenario: string, body: string, reviewRequested: boolean) {
  const counts = new Set(Array.from(body.matchAll(/\b(\d+)\s+laps?\b/gi), match => match[1]));
  const approximate = /\b(?:about|around|roughly|approximately|nearly|almost)\s+(?:\d+|[a-z-]+(?:\s+[a-z-]+)?)\s+laps?\b/i.test(body);
  const uncertain = scenario !== "github" && (approximate || counts.size > 1);
  const checks = scenario === "github"
    ? ["Unverified", "Unverified"]
    : [
        /\bVIOLET\b/.test(body) ? "Pass" : "Fail",
        uncertain ? "Uncertain" : counts.has("42") ? "Pass" : "Fail",
      ];
  const manual = reviewRequested || uncertain || scenario === "review" || scenario === "github";
  return { checks, uncertain, manual, passed: checks.every(result => result === "Pass") };
}
