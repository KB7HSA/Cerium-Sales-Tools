/**
 * Turns a stage playbook (PDF or plain text) into a reviewable list of steps per stage.
 * Parsing is best-effort: the result is always reviewed and edited before it is saved.
 */

export type StepType = "Step" | "Exit criterion" | "Adoption criterion" | "Prerequisite";
export const STEP_TYPES: StepType[] = ["Step", "Prerequisite", "Exit criterion", "Adoption criterion"];

export interface DraftStep {
  key: string;
  stage: string;
  type: StepType;
  title: string;
  details: string;
  owner: string;
  required: boolean;
  page: number | null;
}

export interface ParsedPlaybook {
  stages: string[];
  steps: DraftStep[];
  pageCount: number;
  /** True when the stage names came from the document itself rather than the names entered at upload. */
  stagesFromDocument: boolean;
}

export const MAX_PLAYBOOK_BYTES = 25 * 1024 * 1024;

/** Suggested stage names per track, used when the document does not list them. */
export function defaultStagesFor(track: string): string[] {
  const t = track.trim().toLowerCase();
  if (t === "cisco iq") return ["Onboard", "Integrate", "Adopt", "AI Powered"];
  return ["Onboard", "Implement", "Use", "Engage", "Adopt", "Optimize"];
}

let seq = 0;
const nextKey = () => `s${++seq}`;

/** "D O N E W H E N" -> "DONEWHEN"; leaves ordinary text alone. */
function collapseSpaced(line: string) {
  const tokens = line.trim().split(/\s+/);
  if (tokens.length < 3) return line.trim();
  const singles = tokens.filter((t) => t.length === 1).length;
  return singles / tokens.length >= 0.7 ? tokens.join("") : line.trim();
}
const squash = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").toUpperCase();

const OWNERS = ["Partner + customer", "Customer admin", "Customer user", "Customer", "Partner", "Automatic", "Cisco"];
const BULLET = /^\s*(?:[•●▪◦‣\-–*]|\d{1,2}[.)])\s+/;
const NUMBERED_SECTION = /^0?\d{1,2}$/;

interface PageLines {
  page: number;
  raw: string[];
  flat: string[];
}

function pagesFromText(pages: string[]): PageLines[] {
  return pages.map((p, i) => {
    const raw = p
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter((l) => l && !/^©/.test(l) && !/all rights reserved/i.test(l));
    return { page: i + 1, raw, flat: raw.map((l) => squash(collapseSpaced(l))) };
  });
}

function isHeading(line: string, flat: string, stageFlats: Set<string>) {
  if (NUMBERED_SECTION.test(line)) return true;
  if (/^STEP\d+$/.test(flat) || /^STAGE\d+/.test(flat) || /^GATE\d+$/.test(flat)) return true;
  if (flat === "DONEWHEN" || stageFlats.has(flat)) return true;
  const spaced = collapseSpaced(line) !== line.trim();
  return spaced;
}

/** Reads bullet items starting at `from` until a heading; continuation lines join the previous bullet. */
function readBullets(p: PageLines, from: number, stageFlats: Set<string>, stopAt?: (flat: string) => boolean) {
  const items: string[] = [];
  let i = from;
  for (; i < p.raw.length; i++) {
    const line = p.raw[i];
    const flat = p.flat[i];
    if (stopAt?.(flat)) break;
    if (BULLET.test(line)) items.push(line.replace(BULLET, ""));
    else if (isHeading(line, flat, stageFlats)) break;
    else if (items.length) items[items.length - 1] += ` ${line}`;
    else break;
  }
  return { items: items.map(tidy), end: i };
}

function tidy(s: string) {
  return s.replace(/\s+/g, " ").replace(/\s([,.;:])/g, "$1").trim();
}

function shorten(s: string, n = 250) {
  return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
}

function titleCase(s: string) {
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\bAi\b/g, "AI").replace(/\bIq\b/g, "IQ");
}

function makeStep(stage: string, type: StepType, text: string, page: number, extra?: Partial<DraftStep>): DraftStep {
  const full = tidy(text);
  return {
    key: nextKey(),
    stage,
    type,
    title: shorten(full),
    details: full.length > 250 ? full : "",
    owner: "",
    required: type !== "Prerequisite",
    page,
    ...extra,
  };
}

/** Finds a "STEP 1 / Onboard / STEP 2 / Integrate …" overview page and the stage names it defines. */
function findOverview(pages: PageLines[]) {
  for (const p of pages) {
    const found: { n: number; name: string; at: number }[] = [];
    p.flat.forEach((f, i) => {
      const m = /^STEP(\d{1,2})$/.exec(f);
      const next = p.raw[i + 1];
      if (m && next && next.length <= 40 && !BULLET.test(next)) found.push({ n: Number(m[1]), name: titleCase(collapseSpaced(next).length < next.length ? next.replace(/\s/g, "") : next), at: i + 2 });
    });
    if (found.length >= 2) return { page: p, stages: found.sort((a, b) => a.n - b.n) };
  }
  return null;
}

export function parsePlaybookPages(pageTexts: string[], fallbackStages: string[]): ParsedPlaybook {
  const pages = pagesFromText(pageTexts);
  const overview = findOverview(pages);
  const stages = overview ? overview.stages.map((s) => s.name) : fallbackStages.filter((s) => s.trim());
  const stageFlats = new Set(stages.map(squash));
  const stageByFlat = new Map(stages.map((s) => [squash(s), s]));
  const steps: DraftStep[] = [];

  // 1. Overview page: steps per stage, then one "done when" exit criterion per stage in order.
  if (overview) {
    const p = overview.page;
    for (const s of overview.stages) {
      const { items } = readBullets(p, s.at, stageFlats, (f) => /^STEP\d+$/.test(f) || f === "DONEWHEN");
      for (const it of items) steps.push(makeStep(s.name, "Step", it, p.page, { required: true }));
    }
    let k = 0;
    p.flat.forEach((f, i) => {
      if (f !== "DONEWHEN") return;
      const stage = overview.stages[k++]?.name;
      if (!stage) return;
      const parts: string[] = [];
      for (let j = i + 1; j < p.raw.length && p.flat[j] !== "DONEWHEN" && !isHeading(p.raw[j], p.flat[j], stageFlats); j++) parts.push(p.raw[j]);
      if (parts.length) steps.push(makeStep(stage, "Exit criterion", parts.join(" "), p.page, { title: shorten(`Done when: ${tidy(parts.join(" "))}`) }));
    });
  }

  // 2. Stage detail pages ("STAGE 1 · ONBOARD"): each numbered section becomes a step with its bullets as details.
  let current: string | null = null;
  for (const p of pages) {
    if (overview && p.page === overview.page.page) continue;
    const header = p.flat.find((f) => /^STAGE\d+/.test(f));
    if (header) {
      const name = header.replace(/^STAGE\d+/, "");
      current = stageByFlat.get(name) ?? stages.find((s) => name.endsWith(squash(s))) ?? current;
    } else if (p.flat.includes("REFERENCE") || p.flat.includes("APPENDIX")) {
      current = null;
    } else if (!overview) {
      const hit = p.raw.findIndex((l, i) => l.length <= 40 && stageFlats.has(p.flat[i]));
      if (hit >= 0) current = stageByFlat.get(p.flat[hit]) ?? current;
    }
    if (!current) continue;
    const isPrep = p.raw.some((l) => /before (the call|you schedule|you click|you start)/i.test(l));

    // Adoption checklist rows: "<n> <Stage> <criterion…> <who acts>"
    const stageAlt = stages.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const rowRe = stageAlt ? new RegExp(`^(\\d{1,2}) (${stageAlt}) (.+)$`, "i") : null;
    let rows = 0;
    if (rowRe) {
      for (const line of p.raw) {
        const m = rowRe.exec(line);
        if (!m) continue;
        const stage = stages.find((s) => s.toLowerCase() === m[2].toLowerCase()) ?? m[2];
        let rest = m[3];
        const owner = OWNERS.find((o) => rest.endsWith(` ${o}`)) ?? "";
        if (owner) rest = rest.slice(0, -owner.length).trim();
        steps.push(makeStep(stage, "Adoption criterion", `Criterion ${m[1]}: ${rest}`, p.page, { owner }));
        rows++;
      }
    }
    if (rows >= 3) continue;

    for (let i = 0; i < p.raw.length; i++) {
      if (!NUMBERED_SECTION.test(p.raw[i])) continue;
      let j = i + 1;
      while (j < p.raw.length && /^(GATE|STEP)\d+$/.test(p.flat[j])) j++;
      // A short kicker such as "A S S E T S" or "ENTITLEMENT" above the real title becomes a prefix.
      let kicker = "";
      const isKicker = (k: number) =>
        k + 1 < p.raw.length && !BULLET.test(p.raw[k + 1]) && (collapseSpaced(p.raw[k]) !== p.raw[k] || /^[A-Z &]{3,}$/.test(p.raw[k]));
      if (j < p.raw.length && isKicker(j)) {
        // Letter-spaced kickers lose their word breaks, so only plain ones are kept as a prefix.
        kicker = collapseSpaced(p.raw[j]) === p.raw[j] ? titleCase(p.raw[j]) : "";
        j++;
      }
      const title = p.raw[j];
      if (!title || BULLET.test(title) || title.length > 80) continue;
      const { items } = readBullets(p, j + 1, stageFlats);
      if (!items.length) continue;
      steps.push(makeStep(current, isPrep ? "Prerequisite" : "Step", kicker && !/^(Step|Gate)\d/.test(kicker) ? `${kicker}: ${title}` : title, p.page, { details: items.join("\n"), required: false }));
    }

    // Generic documents: bullet lists under the nearest stage heading (a short line naming a stage).
    if (!overview) {
      let stage: string = current;
      p.raw.forEach((line, i) => {
        if (line.length <= 40 && !BULLET.test(line)) {
          const named = stageByFlat.get(p.flat[i]) ?? stages.find((s) => new RegExp(`\\b${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(line) && line.length <= s.length + 20);
          if (named) stage = named;
          return;
        }
        if (!BULLET.test(line)) return;
        const prev = p.raw[i - 1];
        if (prev && BULLET.test(prev)) return;
        const { items } = readBullets(p, i, stageFlats);
        for (const it of items) steps.push(makeStep(stage, isPrep ? "Prerequisite" : "Step", it, p.page, { required: !isPrep }));
      });
      current = stage;
    }
  }

  // De-duplicate identical text within a stage.
  const seen = new Set<string>();
  const unique = steps.filter((s) => {
    const k = `${s.stage}|${s.type}|${squash(s.title)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const order = (s: string) => {
    const i = stages.indexOf(s);
    return i < 0 ? 99 : i;
  };
  const typeOrder: Record<StepType, number> = { Prerequisite: 0, Step: 1, "Exit criterion": 2, "Adoption criterion": 3 };
  unique.sort((a, b) => order(a.stage) - order(b.stage) || typeOrder[a.type] - typeOrder[b.type] || (a.page ?? 0) - (b.page ?? 0));
  return { stages, steps: unique, pageCount: pages.length, stagesFromDocument: !!overview };
}

// ---------- "Key activities / Customer objectives" slides (pasted or copied text) ----------
const SLIDE_BULLET = /^\s*(?:[•●▪◦‣·\-–*]|\d{1,2}[.)])\s*/;
const KEY_ACTIVITIES = /^key activities\b/i;
const OBJECTIVES = /^customer objectives\b/i;
const EXIT = /^telemetry[- ]driven exit criteria\s*:?\s*(.*)$/i;
const ACCELERATOR = /^watch or sign[- ]?up (?:for )?accelerators?\s*:\s*(.+)$/i;
const NOISE = /^(©|\(c\)\s)|channel partner use only|not for public distribution|^cisco$/i;

/** True when text looks like Cisco's stage slides: stage headings with Key activities and exit criteria. */
export function looksLikeActivitySlides(text: string) {
  return /key activities/i.test(text) && /exit criteria/i.test(text);
}

/**
 * Reads stage slides laid out as "Stage name / Key activities / Customer objectives / Telemetry-driven exit
 * criteria / Watch or sign-up for Accelerators". Works on text copied from screenshots, where columns may
 * arrive one after the other. `page` is the source (screenshot) number of each block, when known.
 */
export function parseActivitySlides(blocks: { text: string; page: number }[], fallbackStages: string[]): ParsedPlaybook & { useCase: string | null } {
  const stages = [...fallbackStages];
  const known = (line: string) => stages.find((s) => s.toLowerCase() === line.trim().toLowerCase());
  const steps: DraftStep[] = [];
  let useCase: string | null = null;
  let stage = stages[0] ?? "Stage 1";
  let sawStage = false;

  for (const block of blocks) {
    const lines = block.text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l && !NOISE.test(l));
    let mode: "activities" | "objectives" | "exit" | "none" = "none";
    let last: DraftStep | null = null;

    lines.forEach((raw, i) => {
      const next = lines[i + 1] ?? "";
      const isBullet = SLIDE_BULLET.test(raw) && !/^\d/.test(raw.replace(SLIDE_BULLET, "x"));
      const line = isBullet ? raw.replace(SLIDE_BULLET, "").trim() : raw;
      if (!line) return;

      // Header row, sometimes copied as one line: "Key activities Customer objectives".
      if (KEY_ACTIVITIES.test(line)) {
        mode = "activities";
        last = null;
        return;
      }
      if (OBJECTIVES.test(line)) {
        mode = "objectives";
        last = null;
        return;
      }
      // Stage heading: a known stage name, or a short title line directly above "Key activities".
      const shortTitle = !isBullet && !line.includes(":") && line.length <= 30 && line.split(" ").length <= 3 && /^[A-Z]/.test(line);
      if (!isBullet && (known(line) || (shortTitle && KEY_ACTIVITIES.test(next)))) {
        const name = known(line) ?? line;
        if (!sawStage) {
          // Stage names come from the slides: drop the suggested list the first time a heading is seen.
          stages.length = 0;
          sawStage = true;
        }
        if (!stages.includes(name)) stages.push(name);
        stage = name;
        mode = "none";
        last = null;
        return;
      }
      // Kicker above a stage heading, e.g. "Simplified Operations".
      if (mode === "none" && shortTitle && i + 1 < lines.length && (known(next) || KEY_ACTIVITIES.test(lines[i + 2] ?? ""))) {
        useCase ??= line;
        return;
      }

      const acc = ACCELERATOR.exec(line);
      if (acc) {
        const what = acc[1].replace(/\.$/, "").trim();
        last = makeStep(stage, "Step", `Watch or sign up for the ${what} Accelerator${/\band\b|,/.test(what) ? "s" : ""}`, block.page, { required: false, owner: "Partner + customer" });
        steps.push(last);
        mode = "objectives";
        return;
      }
      const exit = EXIT.exec(line);
      if (exit) {
        mode = "exit";
        last = null;
        if (exit[1]) {
          last = makeStep(stage, "Exit criterion", exit[1], block.page, { owner: "Telemetry", details: "Telemetry-driven exit criterion" });
          steps.push(last);
        }
        return;
      }

      const continues = last !== null && !isBullet && /^[a-z0-9(%]/.test(line);
      if (mode === "exit") {
        if (continues && last) {
          last.title = shorten(tidy(`${last.title} ${line}`));
          return;
        }
        last = makeStep(stage, "Exit criterion", line, block.page, { owner: "Telemetry", details: "Telemetry-driven exit criterion" });
        steps.push(last);
        return;
      }
      // Columns often arrive interleaved, so any other line outside the exit criteria is read as a key activity.
      {
        const current = last as DraftStep | null;
        if (isBullet) {
          if (current && current.type === "Step") current.details = current.details ? `${current.details}\n${tidy(line)}` : tidy(line);
          else {
            last = makeStep(stage, "Step", line, block.page);
            steps.push(last);
          }
          return;
        }
        if (continues && current && !current.details) {
          current.title = shorten(tidy(`${current.title} ${line}`));
          return;
        }
        last = makeStep(stage, "Step", line, block.page);
        steps.push(last);
      }
    });
  }

  for (const s of steps) if (!stages.includes(s.stage)) stages.push(s.stage);
  const seen = new Set<string>();
  const unique = steps.filter((s) => {
    const k = `${s.stage}|${s.type}|${squash(s.title)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const order = (st: string) => stages.indexOf(st);
  unique.sort((a, b) => order(a.stage) - order(b.stage) || Number(b.required) - Number(a.required) || (a.type === "Exit criterion" ? 1 : 0) - (b.type === "Exit criterion" ? 1 : 0));
  return { stages, steps: unique, pageCount: blocks.length, stagesFromDocument: sawStage, useCase };
}

/** Parses text pasted by the user (or a .txt/.md file): stage slides when recognised, otherwise the generic reader. */
export function parsePlaybookText(text: string, fallbackStages: string[], page = 1): ParsedPlaybook {
  if (looksLikeActivitySlides(text)) return parseActivitySlides([{ text, page }], fallbackStages);
  return parsePlaybookPages(text.split(/\f/), fallbackStages);
}

/** Extracts page text from a PDF or text file in the browser and parses it. Nothing leaves the browser. */
export async function parsePlaybookFile(file: File, fallbackStages: string[]): Promise<ParsedPlaybook & { pages: string[] }> {
  const lower = file.name.toLowerCase();
  if (file.size > MAX_PLAYBOOK_BYTES) throw new Error(`That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is 25 MB.`);
  if (lower.endsWith(".txt") || lower.endsWith(".md")) {
    const text = await file.text();
    return { ...parsePlaybookText(text, fallbackStages), pages: text.split(/\f/) };
  }
  if (!lower.endsWith(".pdf")) throw new Error("Choose a PDF playbook, or a .txt or .md file.");
  let pages: string[];
  try {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = '/assets/pdfjs/pdf.worker.min.mjs';
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    pages = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const lines: { y: number; text: string }[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !('transform' in item)) continue;
        const y = item.transform[5];
        const last = lines[lines.length - 1];
        if (last && Math.abs(last.y - y) < 3) last.text += ' ' + item.str;
        else lines.push({ y, text: item.str });
      }
      pages.push(lines.map((line) => line.text).join('\n'));
    }
  } catch {
    throw new Error("The PDF could not be read. It may be protected or scanned as images.");
  }
  if (!pages.some((t) => t.trim())) throw new Error("No text was found in this PDF. It may be a scanned image; add the steps by hand instead.");
  return { ...parsePlaybookPages(pages, fallbackStages), pages };
}
