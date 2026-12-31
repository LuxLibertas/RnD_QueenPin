# R&D QueenPin MCP extension

Lets the AI app you already use work with your QueenPin portfolio. It's optional and installed separately. Without it, QueenPin stays exactly as it is: local and free of AI.

Your AI can look up nearly everything QueenPin shows. If you allow it, it can also change what you can change there, by the same rules. Restoring a backup and importing stay in QueenPin.

**Contents:** [What it does](#what-it-does) · [Your data and your AI](#your-data-and-your-ai) · [Install](#install) · [Settings and permissions](#settings-and-permissions) · [Working by hand and with AI](#working-by-hand-and-with-ai) · [Limitations](#limitations) · [If something goes wrong](#if-something-goes-wrong)

## What it does

MCP (Model Context Protocol) is a standard way for AI apps to use other software. This extension is a small program that your AI app starts on your computer. It reads your QueenPin database file directly, so QueenPin doesn't need to be running.

You can ask, for example:
- "Which decisions are overdue in QueenPin?"
- "Who is over capacity over the next few weeks?"
- "How healthy are our projects?"
- "If the stability read-out slips by a month, what else moves?"
- "What changed since Monday?"
- "Why did we pivot on the capping route?"

The answers use QueenPin's own calculations. Ask by name: the AI looks up the item, and should ask you if several match.

### What your AI can look up

| Tool | What it answers |
|---|---|
| `portfolio_overview` | How the portfolio stands today |
| `list_attention` | What needs attention, and why |
| `find_items` | Finds objectives, projects, milestones, gates, people and approaches |
| `get_work_item` | One objective or project, in as much detail as asked for |
| `get_milestone_or_gate` | One milestone, or one gate with its criteria and decisions |
| `list_milestones_and_gates` | What's open, due soon, overdue or awaiting a decision |
| `get_resources` | Who is on what: now, in the months ahead, and planned against actual |
| `get_person` | One person's work, capacity and leave |
| `get_scenario` | What-if plans against the real plan |
| `analyse_dependencies` | What waits on what, and what a slip would do |
| `get_register` | Risks, decisions and evidence |
| `get_trends` | How things have moved over time |
| `get_changes` | What changed since a date, by people and by AI |
| `get_workspace` | Settings, backups and how to restore one |
| `get_finance` | Costs, cost rates and budgets. Only with finance on |

### What your AI can change

Nothing, until you switch on `QUEENPIN_ALLOW_CHANGES`. Then these tools appear as well:

| Tool | What it does |
|---|---|
| `create_work_item` | Creates an objective or a project |
| `edit_work_item` | Changes an objective's or project's name, owner, status, priority, importance, critical mark or dates |
| `record_progress` | Records a project's health, an objective's confidence, a measured value, or an approach and how it's going |
| `save_milestone` | Adds a milestone, or changes, moves or completes one |
| `save_gate` | Adds a decision gate, or changes its details, expected date or linked milestones |
| `save_risk` | Adds or changes a risk |
| `save_evidence` | Adds evidence, except on a decision gate, or corrects it |
| `save_person` | Adds a person, or changes their role, capacity, skills or notes, or adds leave |
| `set_capacity` | Sets someone's planned time, the time an item needs, or what was really spent in a month |
| `save_scenario` | Builds a what-if plan, which leaves the real one alone |
| `link_items` | Links projects to objectives, and records what waits for what |
| `archive_item` | Archives any of these or brings it back |
| `save_cost` | Plans a cost, or sets what a person costs a month. Only with finance on |
| `workspace_action` | Backs up, exports to a file, or takes a trends snapshot. An export needs finance on, because it holds everything |

Permanent and far-reaching changes start with a preview, which saves nothing:

| Tool | What it previews |
|---|---|
| `preview_record` | A new version of an objective, closing a risk, an entry in the decision log or a correction of one, linking evidence to something else |
| `preview_gate_change` | At a gate: a decision or a correction of one, a new criterion, locking the criteria, evidence, settling a condition, releasing the people after a NO-GO or PIVOT |
| `preview_baseline` | Committing a project, milestone or gate to a date, or changing a committed date |
| `preview_plan_or_settings` | Promoting or discarding a what-if plan, deleting a period of leave, changing settings |
| `preview_cost_change` | Setting or replacing a budget, deleting a monthly cost, the currency and the budget tolerance. Only with finance on |
| `confirm_change` | Saves what a preview showed |

QueenPin's own rules apply to the AI as they do to you. Some apply only to the AI:
- **It works from current data.** If you change an item after the AI read it, the AI's change is refused and it has to read the item again. For a decision at a gate, that includes the gate's evidence.
- **It has to give a reason** wherever QueenPin asks you for one, such as when a milestone's forecast moves. It should use yours, or ask.
- **Every change is marked.** The history shows `[AI]` in front of it, for good.
- **It has to say who decided.** When it records a decision, it names someone only if you said they decided. Otherwise the decision is saved as "not recorded". It isn't meant to assume that a gate's owner decided.
- **Permanent changes take two steps:** a preview, then a confirmation.
- **Your data is backed up first,** if the last manual or automatic backup is more than 24 hours old. These backups are listed as manual ones in QueenPin's Settings. They aren't deleted automatically, so remove old ones yourself.
- **The same request sent twice creates one item,** if the second comes within 24 hours.

Example requests:
- "Create an objective for a two-hour sepsis test, owned by Farid, wanted by the end of June."
- "Move the formulation specification two weeks later. The lipid supplier delivered late."
- "Put Farid on the lead molecule at 50% for February, then back to his current plan."
- "Anika is on leave from 8 to 19 February."
- "Lower the sensitivity target to 85%, because the reference lab changed its method."
- "Daniel decided yesterday: the formulation gate is a conditional go, as long as the 12-week data confirms the particle size."
- "Try a what-if where Farid moves 20% to the lead molecule until March. Who would be over capacity?"
- "Freeze today's forecast as the budget for the lead molecule."

### When it asks you first

Some changes are too important for the AI to make on its own. For those, QueenPin asks you itself, through your AI app, and saves nothing unless you say yes there. Saying yes in the chat doesn't count. This applies to everything in the preview table above.

Everything else is saved straight away, including archiving, planned time and costs. You can change those back. The AI's answer gives the old and new values, which is what you need for that.

Five things are worth knowing before you say yes:
- **A gate's first piece of evidence locks its acceptance criteria.** Later criteria are marked as added late, for good.
- **A decision changes nothing else.** After a NO-GO, people stay booked until you release them.
- **Some old values aren't kept.** QueenPin's history always says that something was edited, but often not what it said before. For example, it doesn't keep a gate's old wording, a setting's old value, what a person cost, or the note of a deleted period of leave. The AI's answer shows them, so keep it if you may want to go back.
- **Correcting a CONDITIONAL GO, or deciding again, drops its open conditions.** QueenPin then stops tracking them. The question lists them.
- **The backup folder is a setting too.** Copies of the whole workspace, finance included, go there. Check the folder's path if the AI wants to change it.

Not every AI app can show this question:

| AI app | Can it ask? |
|---|---|
| Claude Code, in a terminal | Yes |
| Claude Code, running unattended | No, so permanent changes are refused |
| Claude Desktop | Not tested. Other users report that it can't |

**The question isn't proof that a person agreed.** Some AI apps can be set to answer such questions automatically, for example with hooks in Claude Code, and QueenPin can't tell the difference. Check your app's settings if you rely on it.

If your app can't ask, make those changes in QueenPin. You can also turn the question off with `QUEENPIN_ASK_BEFORE_PERMANENT`, which makes sense for work that runs with nobody there to answer. Then only the AI's own judgement stands between a preview and a permanent change.

## Your data and your AI

- The extension runs on your computer and makes no network connections itself.
- **Whatever it reads goes to the AI you use, which may be a cloud service.** So QueenPin's promise that nothing leaves your computer no longer covers what your AI looks up.
- **The choice of AI is yours, and so is the responsibility for it.** QueenPin can't tell which AI is connected or how secure it is. Your organisation may have rules about this.
- Your portfolio includes people's names, workloads and leave.
- An AI app that can also open files or run commands on your computer can reach the database file without this extension, so the settings below don't limit it.

## Before you start

You need:
- QueenPin v0.1.0, opened at least once
- Node.js 24 or later, which QueenPin already needs
- the full path of your database: `rnd.sqlite`, in the `data` folder where QueenPin is installed

To try it safely first, use a copy of the database file. Close QueenPin before you copy it.

## Install

Unzip `rnd-queenpin-mcp-0.1.0.zip` into a folder you'll keep. In the examples below, replace both paths with your own.

### Claude Code

```
claude mcp add rnd-queenpin --scope user --env "QUEENPIN_DATABASE=C:\Users\you\QueenPin\data\rnd.sqlite" -- node "C:\Users\you\rnd-queenpin-mcp\server\index.mjs"
```

Start a new session, type `/mcp`, and check that `rnd-queenpin` is connected.

This only lets it read. To allow changes, remove it with `claude mcp remove rnd-queenpin` and add it again with `--env "QUEENPIN_ALLOW_CHANGES=true"` after the first `--env` setting.

### Claude Desktop (not tested yet)

Open `rnd-queenpin-mcp-0.1.0.mcpb` with Claude Desktop, choose Install, then pick your database file. The other settings appear as switches, all in their safe position.

### Visual Studio Code and other AI apps (not tested yet)

Most apps that can start a local MCP server accept settings like these. In VS Code they go in `.vscode/mcp.json`, with `servers` in place of `mcpServers`.

```json
{
  "mcpServers": {
    "rnd-queenpin": {
      "type": "stdio",
      "command": "node",
      "args": ["C:\\Users\\you\\rnd-queenpin-mcp\\server\\index.mjs"],
      "env": {
        "QUEENPIN_DATABASE": "C:\\Users\\you\\QueenPin\\data\\rnd.sqlite",
        "QUEENPIN_ALLOW_CHANGES": "false",
        "QUEENPIN_INCLUDE_FINANCE": "false",
        "QUEENPIN_ASK_BEFORE_PERMANENT": "true"
      }
    }
  }
}
```

### Cloud AI services

The extension works only with AI apps that can start a program on your computer. Services that connect to a web address, such as Microsoft Copilot Studio, can't use it.

## Settings and permissions

You set these in your AI app, never through the AI. They're read when the extension starts, so restart the AI app or its session after a change.

| Setting | Values | If not set |
|---|---|---|
| `QUEENPIN_DATABASE` | Full path of the database file | The extension explains what's missing |
| `QUEENPIN_ALLOW_CHANGES` | `true` or `false` | `false`: the AI can only read |
| `QUEENPIN_INCLUDE_FINANCE` | `true` or `false` | `false`: costs and budgets are left out |
| `QUEENPIN_ASK_BEFORE_PERMANENT` | `true` or `false` | `true`: you're asked before a permanent change |

**With finance off,** QueenPin's costs, cost rates, budgets, forecasts and over-budget flags are left out, the AI can't change them, and it's told so. Three things to know:
- Flag counts can be lower than on your dashboard.
- Text that people typed, such as a decision or a note, is passed on as written, even if it mentions money.
- An item's "last updated" day can still reflect a change to its costs, though not what the change was.

Turning finance off applies to new sessions. It doesn't remove figures an AI has already seen.

## Working by hand and with AI

You can switch between the two at any time, on the same item, with QueenPin open or closed. Nothing needs turning on or off.

- **After the AI changes something, reload the page in QueenPin.** An open page keeps showing the old values.
- **Don't save a form you opened before the AI's change.** QueenPin saves every field in the form, so the AI's change to those fields would be put back to the old values. Close the form, reload the page and start again. The history shows both changes, so you can see if this happened.
- **After you change something, just carry on.** The AI reads again before it changes the same item.
- **You can stop the AI at any time.** A change it was making is either saved in full or not at all, and one that hadn't started isn't made. Ask what changed, or look in Activity.

**Before you hand over to the AI,** save or close any open form in QueenPin. **When you take over again,** reload the page.

**To see what the AI did,** open Risks & Decisions, then Activity, and look for `[AI]`. You can also ask "What did AI change this week?"

**To reverse a change,** ask the AI, or do it yourself in QueenPin. The reversal is recorded as a new change, and the first one stays in the history. Restoring a backup reverses everything since that backup, your own changes too. Only QueenPin can do that, under Settings. Wait until the AI has finished what it's doing before you restore.

**To go back to working only by hand,** set `QUEENPIN_ALLOW_CHANGES` to `false` and restart the AI app or session. The AI can then still read.

To stop using it, remove the extension from your AI app. In Claude Code: `claude mcp remove rnd-queenpin`. QueenPin isn't affected.

## Limitations

- **The AI can misunderstand you.** QueenPin's rules stop it from breaking your records, not from recording the wrong thing. Check what it says it changed, and check a figure before you act on it.
- **It works with QueenPin v0.1.0 only,** and with one database. For a second database, add the extension again under another name.
- **Tested on Windows 11 with Claude Code.** The files for macOS and Linux are included but haven't been tried, and nor have other AI apps.
- **It can't restore a backup, import, or undo.** A reversal is a new change.
- **It can't refresh an open QueenPin page, or protect a change from a form you opened earlier.** See [Working by hand and with AI](#working-by-hand-and-with-ai).
- **A trends snapshot can't be marked as made by AI,** because QueenPin keeps no history entry for one.
- **The package isn't signed,** so Claude Desktop may warn you when you install it.

[docs/coverage-map.md](docs/coverage-map.md) in the repository lists everything it can and can't do, with reasons. Changes to QueenPin that would remove some of these limits are proposed in [docs/app-changes.md](docs/app-changes.md).

## If something goes wrong

| The AI reports | What to do |
|---|---|
| No workspace is set | Set `QUEENPIN_DATABASE` to the path of your database file |
| The path isn't a full path | Write it out in full, starting with the drive letter on Windows. Quotes around it do no harm |
| There is no database at the configured path | Check the path. The extension never creates a database |
| The file is empty or isn't a QueenPin database | Choose `rnd.sqlite` in QueenPin's `data` folder |
| The database is from an older or newer version | Use matching versions of QueenPin and the extension |
| QueenPin stopped in the middle of saving | Open QueenPin once, then ask again |
| QueenPin is saving something | Wait a few seconds, then ask again |
| The database file or its folder is read-only | Give your user account permission to change the file and its folder |
| The disk is full, or the drive failed to read or write | Free some space, or check that the drive is connected. Nothing was changed |
| The item has changed since it was read | Nothing to fix. Ask the AI to read it again and tell you what's different |
| It can't show you QueenPin's question | Make the change in QueenPin, or see [When it asks you first](#when-it-asks-you-first) |
| The backup folder can't be used, or isn't a full path | Check that its drive is connected, or set a full path in QueenPin's Settings, such as `D:\QueenPin backups`. The AI can't change anything until this works |
| It has no tool to change things | Set `QUEENPIN_ALLOW_CHANGES` to `true`, then restart the AI app or session |
| The extension doesn't start | Check that `node --version` shows 24 or later, and that each setting is spelt as above. The AI app's log gives the reason |

## For developers

Everything is in this folder, and the main app doesn't depend on it. Building needs the QueenPin source beside it, as in the repository. The tests also run some of the app's screens, so run `npm ci` in the main folder too.

| Command | What it does |
|---|---|
| `npm ci` | Install |
| `npm run check` | Type-check, lint, build, package and test |
| `npm run package` | Make the `.mcpb` and `.zip` in `release/` |
| `npm run test:app` | Test beside the real app. Run `npm run build` in the main folder first |

On Windows, run the tests from a path with an upper-case drive letter (`C:\`), or every suite fails.

The package holds open-source software from others. Their licences are in `THIRD-PARTY-LICENCES.txt`, which the build writes. It stops if one is missing.

Design decisions are in [docs/decisions/](docs/decisions/), the list of what the AI can do, and what it can't and why, is in [docs/coverage-map.md](docs/coverage-map.md), and how well an AI does with it is in [docs/evaluation.md](docs/evaluation.md).
