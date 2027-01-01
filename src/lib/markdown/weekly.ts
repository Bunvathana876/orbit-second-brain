import type { IndexedNote } from "@/types/orbit";
import { maskCodeSegments } from "./parser.ts";
import { getLocalTodayDateString } from "../vault/repository.ts";

export function weeklyReview(notes: IndexedNote[], folder: string, now = new Date()) {
  const monday = new Date(now);
  monday.setDate(now.getDate() - (now.getDay() + 6) % 7);
  const dates = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(monday);
    day.setDate(monday.getDate() + i);
    return getLocalTodayDateString(day);
  });
  const days = notes.filter(n => n.folder === folder && dates.includes(n.title))
    .sort((a, b) => a.title.localeCompare(b.title))
    .map(note => {
      const lines = note.body.split(/\r?\n/);
      const tasks = maskCodeSegments(note.body).split(/\r?\n/).flatMap((line, i) =>
        /^\s*[-*+] \[ \]\s+/.test(line) ? [lines[i].trim()] : []);
      const links = note.outgoingLinks.filter(l => l.status !== "resolved").map(l => l.raw);
      const source = (folder === "/" ? "/" : "") + note.path.slice(0, -3);
      const items = [...tasks, ...links.map(link => "- Check `" + link + "`")];
      return { note, items, markdown: ["## [[" + source + "]]", ...items].join("\n") };
    });
  return {
    days,
    title: "Week of " + dates[0],
    body: days.map(d => d.markdown).join("\n\n"),
  };
}
