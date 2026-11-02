# ADR 0002: Items that belong to a project or an objective

**Status:** Accepted, 2026-11-02

## Context
Milestones, gates, risks, allocations, requirements and decisions can each belong to either a project or an objective. The relationship must be enforced by the database.

## Decision
Use a shared **`work_item` supertype**. `objective` and `project` use the same id as a foreign key to `work_item`. A composite FK on `(id, kind)` with a fixed `kind` on each subtype stops one id being both. Child tables have a single `work_item_id` FK.

Links that span more types use **exclusive-arc columns with a CHECK** requiring exactly one to be set:
- `dependency` (work item or milestone at each end)
- `evidence_link` (work item, milestone, gate or hypothesis)
- `rebaseline` (project, milestone or gate)

## Alternatives rejected
- **Nullable `project_id` and `objective_id` on each child:** repeats the same pair and CHECK on seven or more tables, and complicates the allocation uniqueness rule.
- **Polymorphic `parent_type` and `parent_id`:** the database cannot enforce it.

## Consequences
- Shared fields (name, owner, priority, importance, status, archive state) live in one place, which keeps the combined portfolio view simple.
- Status vocabularies differ by kind, and a CHECK on `(kind, status)` enforces this.
- Reading a full objective or project needs a join.
- `change_event.entity_id` is deliberately a soft reference, because the log covers many entity types and core entities are never deleted.
