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
] as const;
