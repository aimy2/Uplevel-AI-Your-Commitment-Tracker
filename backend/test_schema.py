import re
import unittest
from pathlib import Path


TABLE_SQL = (Path(__file__).resolve().parent.parent / "table.sql").read_text(encoding="utf-8")


class WeeklyLeaderboardSchemaTests(unittest.TestCase):
    def test_weekly_completion_checks_have_distinct_names(self):
        table_match = re.search(
            r"create table if not exists public\.weekly_leaderboard\s*\((.*?)\n\);",
            TABLE_SQL,
            re.IGNORECASE | re.DOTALL,
        )
        self.assertIsNotNone(table_match)
        table_definition = table_match.group(1)
        column_check = re.search(
            r"completed_tasks integer not null\s+constraint\s+(\w+)",
            table_definition,
            re.IGNORECASE,
        )
        total_check = re.search(
            r"constraint\s+(\w+)\s+check\s*\(completed_tasks <= total_tasks\)",
            table_definition,
            re.IGNORECASE,
        )
        self.assertIsNotNone(column_check)
        self.assertIsNotNone(total_check)
        self.assertNotEqual(column_check.group(1), total_check.group(1))

    def test_migration_checks_the_completion_limit_constraint_by_its_own_name(self):
        constraint_name = "weekly_leaderboard_completion_not_over_total_check"
        self.assertIn(f"where conname = '{constraint_name}'", TABLE_SQL)
        self.assertIn(f"add constraint {constraint_name}", TABLE_SQL)


if __name__ == "__main__":
    unittest.main()
