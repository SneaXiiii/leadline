# Timeline partitions

`public.interactions` (the timeline) is partitioned by month on `occurred_at`. The partitions live
in the `interaction_partitions` schema, which only the database owner can use; everything else
reads and writes through `public.interactions` and its row-level security.

Migration `0008` creates monthly partitions for January 2024 through December 2029, plus
`interactions_default`, which catches any row outside them (for example a call logged with a date
far in the past).

## Adding months

Before December 2029, or to cover older history before an import, run as the database owner:

```sql
select app.create_interaction_partitions('2030-01-01', '2031-12-01');
```

It creates only the months that are missing and returns how many it made.

## If rows landed in the default partition

A new monthly partition can't be created while the default partition holds rows for that month.
Check first:

```sql
select date_trunc('month', occurred_at) as month, count(*)
from interaction_partitions.interactions_default
group by 1 order by 1;
```

If any month you want to add has rows there, move them in one transaction: detach the default
partition, create the month, insert the rows from the detached table into `public.interactions`,
delete them from the detached table, and attach it again as the default. Do this with the app
stopped, because the timeline's append-only trigger refuses deletes outside a cascade; disable it
for the move (`alter table public.interactions disable trigger interactions_append_only`) and
enable it again straight after.
