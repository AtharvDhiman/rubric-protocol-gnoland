import type { TaskView } from "./circuit";

export function recommendBounties(tasks: TaskView[], category: string, phrase: string, now: number) {
  const query = phrase.trim().toLowerCase().slice(0, 80);
  return tasks.filter(task => task.status === "OPEN" && task.deadline > now).map(task => {
    const reasons: string[] = [];
    let score = 0;
    if (category && task.rubric?.category === category) { score += 2; reasons.push("Selected category"); }
    if (query && task.rubric && [task.rubric.title, ...task.rubric.clauses].some(text => text.toLowerCase().includes(query))) {
      score += 2; reasons.push("Matching text");
    }
    if (task.deadline - now >= 86400) { score++; reasons.push("At least one day to submit"); }
    return { task, reasons, score };
  }).sort((a, b) => b.score - a.score || a.task.deadline - b.task.deadline || a.task.id.localeCompare(b.task.id));
}
