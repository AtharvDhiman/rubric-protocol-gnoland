export const racingTemplates = [
  {
    id: "pit-wall",
    name: "Pit wall report",
    title: "Write a pit wall report for a three-lap stint",
    tip: "Choose a session from a racing simulator. The report needs measured lap times and a decision the timing data supports.",
    clauses: [
      "Contains exact text: PIT WALL",
      "Name the circuit, car and session. Report three consecutive lap numbers and their times in seconds.",
      "Show the change in seconds from the first lap to the third and identify the fastest lap.",
      "Explain whether to pit or stay out using the timing trend and one observation about tyres or traffic.",
    ],
  },
  {
    id: "lap-times",
    name: "Lap timing CSV",
    title: "Submit three or more laps of sector times as CSV",
    tip: "Set the sector limits for your circuit. The checks validate the submitted rows and ranges. They cannot verify the source of the laps.",
    clauses: [
      "CSV columns: lap,s1_ms,s2_ms,s3_ms",
      "CSV rows: at least 3",
      "CSV unique: lap",
      "CSV range: lap 1 to 999",
      "CSV range: s1_ms 1 to 300000",
      "CSV range: s2_ms 1 to 300000",
      "CSV range: s3_ms 1 to 300000",
    ],
  },
  {
    id: "stewards",
    name: "Stewards review",
    title: "Review track limits in a racing simulator replay",
    tip: "Use a replay you can share with a reviewer. The screenshot stays on your device when you add its digest.",
    clauses: [
      "State the circuit, corner, car number, lap and replay timestamp.",
      "Provide a screenshot showing the car's tyres and the track boundary at that timestamp.",
      "Report the SHA-256 digest of the screenshot and explain whether any tyre touches or remains inside the white line.",
    ],
  },
] as const;

export const templates = [
  {
    name: "GitHub issue",
    title: "Resolve a repository issue",
    clauses: [
      "GitHub merged pull request: owner/repository",
      "GitHub closes issue: owner/repository#123",
      "Explain the user-visible outcome and how it was checked.",
    ],
  },
  {
    name: "Pinned GitHub change",
    title: "Deliver a change at a pinned pull request head",
    clauses: [
      "GitHub pinned pull head: owner/repository",
      "GitHub changed file: owner/repository README.md",
      "GitHub pull adds: owner/repository README.md :: Run the tests",
    ],
  },
  {
    name: "Pull request review",
    title: "Review a pull request",
    clauses: [
      "Identify the pull request and the reviewed commit SHA.",
      "Summarize the change and identify concrete issues or explain the checks performed.",
    ],
  },
  {
    name: "Bug fix",
    title: "Fix a reproducible bug",
    clauses: [
      "Describe the original behavior and the expected behavior.",
      "Explain the root cause and include the regression test result.",
    ],
  },
  {
    name: "Documentation",
    title: "Write a practical setup guide",
    clauses: [
      "List prerequisites and include a working setup example.",
      "Explain how to confirm the setup succeeded and how to recover from common errors.",
    ],
  },
  {
    name: "Research",
    title: "Deliver a research brief",
    clauses: [
      "State the research question, method, and limitations.",
      "Support the conclusion with evidence included in the submission.",
    ],
  },
  {
    name: "Data analysis",
    title: "Analyze a dataset",
    clauses: [
      "Describe the inputs, assumptions and analysis method.",
      "Report the result with units and quantify relevant uncertainty.",
    ],
  },
  {
    name: "AI content",
    title: "Produce a content draft",
    clauses: [
      "Deliver the requested copy and identify its audience.",
      "Describe AI assistance and the factual checks performed.",
    ],
  },
  {
    name: "Freelance work",
    title: "Deliver a scoped task",
    clauses: [
      "Include the agreed deliverable in the submission.",
      "Explain how the deliverable meets the requested scope.",
    ],
  },
  {
    name: "Website development",
    title: "Deliver an accessible web feature",
    clauses: [
      "Include the public preview URL and a report with screenshots or observed results for desktop and mobile.",
      "Describe keyboard navigation, loading and failure states, and report the relevant accessibility checks.",
    ],
  },
  {
    name: "Gno realm development",
    title: "Deliver a Gno realm change",
    clauses: [
      "Provide the realm path, the commit SHA, and the result of the Gno tests.",
      "Explain the state changes, caller authorization, and how they were verified on a local validator or testnet.",
    ],
  },
  {
    name: "Gno package development",
    title: "Deliver a reusable Gno package",
    clauses: [
      "Provide a commit SHA, package import path, and a minimal example that shows the package API.",
      "Include tests covering the expected output and a rejected input.",
    ],
  },
  {
    name: "Gno.land ecosystem contribution",
    title: "Deliver a Gno.land ecosystem contribution",
    clauses: [
      "Include a reproducible contribution with a link, its revision, and instructions for checking the result.",
      "Describe the user or developer problem it solves and report the actual tests performed.",
    ],
  },
] as const;

export type BountyTemplate = typeof templates[number] | typeof racingTemplates[number];

export function templateFields(template?: BountyTemplate) {
  return { title: template?.title ?? "", clauses: template?.clauses.join("\n") ?? "" };
}

// Only named presets can populate a linked draft. Funding stays with the creator.
export function linkedTemplate(id: string | null) {
  return templateFields(racingTemplates.find(item => item.id === id));
}
