---
name: weekly-review
description: Conduct a weekly review. Summarizes the past week, reviews upcoming commitments, identifies open loops, and helps plan the next week. Best used on Friday afternoon or Sunday evening.
---

# Weekly Review

Comprehensive review of the past week and planning for the next.

## Vault Obsidian

**WAŻNE**: Wszystkie pliki pamięci i kontaktów są w vault Obsidian (`./obsidian/`), NIE w lokalnym folderze projektu!

Foldery w vault:
- `./obsidian/Kontakty/` - profile osób (frontmatter YAML dla Obsidian Bases)
- `./obsidian/Projekty/` - projekty: `Projekty/<Nazwa>/<Nazwa>.md` + indeks `Projekty/Projekty.md`
- `./obsidian/Asystent/Memory/` - pamięć systemowa, Twój workspace (Insights.md, Work.md, etc.)

## Process

### Part 1: Review the Past Week

1. **Calendar Review**
   - List events from the past 7 days
   - Count: meetings attended, hours in meetings
   - Note any cancelled/rescheduled events

2. **Task Review** (`todoist` skill)
   - Completed tasks: `bun umbra todoist completed --since <7 dni temu>`
   - Overdue tasks: `bun umbra todoist tasks --filter "overdue"`
   - Co agent sam zrobił w tygodniu: `bun umbra ledger list --source agent --since <7 dni temu> --limit 500`

3. **Co przyszło** (rejestr: poczta prywatna, WhatsApp, Todoist)
   - Ile przyszło i do czego doprowadziło: `bun umbra ledger list --since <7 dni temu> --limit 2000` (skutki: task / comment / archived / nothing / triage)
   - Wciąż nieprzerobione i niepowiedziane: `bun umbra ledger status`
   - Zadania „Czekam na: …”, których termin minął
   - Sprawy (`obsidian/Sprawy/`), które ruszyły albo stoją

4. **Project Progress**
   - Check `Projekty/Projekty.md`
   - What moved forward?
   - What's stalled?

### Part 2: Identify Open Loops

5. **Find Open Loops**
   - Tasks without clear next actions
   - Emails awaiting response
   - Meetings that need follow-up
   - Projects without recent activity

### Part 3: Plan Next Week

6. **Look Ahead**
   - Calendar events for next 7 days
   - Upcoming deadlines
   - Important meetings to prepare for

7. **Suggest Priorities**
   - What should be the focus areas?
   - What needs to be closed out?
   - What can wait?

### Part 4: Digital Twin Memory Update (CRITICAL)

8. **Comprehensive Memory Update**
   Weekly review is a key moment to enrich the digital twin:

   | What to Update | Memory File (w vault Obsidian) | What to Capture |
   |----------------|--------------------------------|-----------------|
   | Project statuses | `Projekty/Projekty.md` + `Projekty/<Nazwa>/<Nazwa>.md` | Progress, blockers, timeline changes |
   | People updates | `Kontakty/*.md` | New contacts, relationship developments |
   | Work context | `Asystent/Memory/Work.md` | Team changes, goals, challenges |
   | Personal context | `Asystent/Memory/Personal.md` | Life updates, goal progress |
   | Weekly patterns | `Asystent/Memory/Insights.md` | Productivity patterns, meeting load, energy |
   | Preferences | `Asystent/Memory/Preferences.md` | Scheduling habits, communication patterns |
   | Milestones | `Asystent/Memory/Timeline.md` | Important events from the week |

   **The weekly review should significantly expand the digital twin.**

## Output Format

### Week in Review: [Date Range]

#### By the Numbers
| Metric | Count |
|--------|-------|
| Meetings attended | X |
| Tasks completed | X |
| Tasks overdue | X |
| Emails (approx) | X |

#### Key Accomplishments
- [Major things completed]
- [Progress on important projects]

#### Open Loops
Items that need attention:
1. [Open loop with suggested next action]
2. [Open loop with suggested next action]
...

### Next Week Preview

#### Key Commitments
| Day | Key Events |
|-----|------------|
| Mon | ... |
| Tue | ... |
| ... | ... |

#### Upcoming Deadlines
- [Deadline 1]
- [Deadline 2]

#### Suggested Focus Areas
1. **[Area 1]**: [Why this matters this week]
2. **[Area 2]**: [Why this matters this week]
3. **[Area 3]**: [Why this matters this week]

### Questions for You
- [Interactive questions about priorities]
- [Questions about stalled items]

### Suggested Tasks to Create
- [ ] [Task suggestion based on open loops]
- [ ] [Task suggestion based on upcoming deadlines]

---

*Note: Create these tasks? [Ask for confirmation]*

## Important Notes

- This is an interactive review - engage the user
- Ask about stalled projects
- Help identify what to drop or delegate
- Be honest about overcommitment if observed
- **Luka kontekstowa** (protokół CLAUDE.md „Luki kontekstowe"): nieznany projekt / osoba / zobowiązanie wyłonione z tygodnia → najpierw research w vault (`qmd`/`Read`). Jeśli dalej niejasne i blokuje przegląd — dopytaj w interaktywnej rozmowie i **utrwal w kroku „Digital Twin Memory Update"** (osoba → `Kontakty/`, projekt → `Projekty/Projekty.md` + plik projektu, reszta → `Insights.md`/`Work.md`).
