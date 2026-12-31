import unittest
from datetime import date
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

import main


class ApiWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.database = MemoryDatabase()
        self.user = {"id": "user-1", "display_name": "Aiman", "share_weekly_score": False}
        main.app.dependency_overrides[main.current_user] = lambda: self.user
        main.app.dependency_overrides[main.get_user_database] = lambda: self.database
        main.app.dependency_overrides[main.get_supabase] = lambda: self.database
        self.client = TestClient(main.app)

    def tearDown(self):
        main.app.dependency_overrides.clear()

    def create_task(self, description, check_date="2027-01-02"):
        return self.client.post(
            "/predictions",
            json={
                "prediction": description,
                "confidence": 80,
                "check_date": check_date,
                "task_category": "Mental",
            },
        )

    def test_health_and_security_headers(self):
        response = self.client.get("/health")
        self.assertEqual(response.json(), {"status": "ok"})
        self.assertEqual(response.headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(response.headers["X-Frame-Options"], "DENY")

    def test_task_create_list_mark_and_delete(self):
        with patch("main.ai_completion", return_value="Challenge reply"):
            created = self.create_task("Read a chapter")
        self.assertEqual(created.status_code, 200)
        task = created.json()
        self.assertEqual(task["user_id"], "user-1")
        self.assertEqual(task["ai_challenge"], "Challenge reply")
        self.assertEqual(self.client.get("/predictions").json()[0]["id"], task["id"])

        marked = self.client.patch(f"/predictions/{task['id']}", json={"outcome": "right"})
        self.assertEqual(marked.status_code, 200)
        self.assertEqual(marked.json()["outcome"], "right")
        self.assertEqual(
            self.client.patch(f"/predictions/{task['id']}", json={"outcome": "wrong"}).status_code,
            409,
        )
        self.assertEqual(self.client.delete(f"/predictions/{task['id']}").status_code, 200)
        self.assertEqual(self.client.get("/predictions").json(), [])

    def test_task_endpoint_rejects_invalid_confidence(self):
        response = self.client.post(
            "/predictions",
            json={
                "prediction": "Read a chapter",
                "confidence": 49,
                "check_date": "2027-01-02",
                "task_category": "Mental",
            },
        )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(self.database.tables["predictions"], [])

    def test_task_is_saved_when_challenger_fails(self):
        with patch("main.ai_completion", side_effect=RuntimeError("provider unavailable")):
            response = self.create_task("Take a walk")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["challenge_unavailable"])
        self.assertEqual(len(self.database.tables["predictions"]), 1)

    def test_ai_completion_retries_once_after_provider_503(self):
        request = main.httpx.Request("POST", "https://example.com/chat/completions")
        responses = [
            main.httpx.Response(503, request=request),
            main.httpx.Response(
                200,
                json={"choices": [{"message": {"content": "Challenge reply"}}]},
                request=request,
            ),
        ]
        with (
            patch.dict(
                "os.environ",
                {
                    "AI_PROVIDER": "api",
                    "AI_API_KEY": "test-key",
                    "AI_API_URL": "https://example.com/chat/completions",
                    "AI_MODEL": "test-model",
                },
            ),
            patch("main.httpx.post", side_effect=responses) as post,
            patch("main.time.sleep") as sleep,
        ):
            result = main.ai_completion([{"role": "user", "content": "Test"}])

        self.assertEqual(result, "Challenge reply")
        self.assertEqual(post.call_count, 2)
        sleep.assert_called_once_with(0.5)

    def test_task_data_is_private_and_unknown_tasks_return_not_found(self):
        with patch("main.ai_completion", return_value="Challenge reply"):
            task = self.create_task("Private task").json()
        self.user = {"id": "user-2", "display_name": "Other", "share_weekly_score": False}
        self.assertEqual(self.client.get("/predictions").json(), [])
        self.assertEqual(
            self.client.patch(f"/predictions/{task['id']}", json={"outcome": "right"}).status_code,
            404,
        )
        self.assertEqual(self.client.delete(f"/predictions/{task['id']}").status_code, 404)

    def test_stats_and_daily_history_use_saved_outcomes(self):
        with patch("main.ai_completion", return_value="Challenge"):
            first = self.create_task("First promise").json()
            second = self.create_task("Second promise").json()
        self.client.patch(f"/predictions/{first['id']}", json={"outcome": "right"})
        self.client.patch(f"/predictions/{second['id']}", json={"outcome": "wrong"})

        with patch("main.app_today", return_value=date(2027, 1, 2)):
            stats = self.client.get("/stats").json()
            history = self.client.get("/history").json()
        self.assertEqual(stats["total"], 2)
        self.assertEqual(stats["accuracy"], 50.0)
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0]["done"], 1)
        self.assertEqual(history[0]["not_done"], 1)
        self.assertEqual(history[0]["commitment"], 50.0)

    def test_profile_create_and_update(self):
        created = self.client.get("/profile")
        self.assertEqual(created.status_code, 200)
        updated = self.client.put(
            "/profile",
            json={"display_name": "New Alias", "share_weekly_score": True},
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json()["display_name"], "New Alias")
        self.assertTrue(updated.json()["share_weekly_score"])
        self.assertEqual(
            self.client.put(
                "/profile",
                json={"display_name": " ", "share_weekly_score": True},
            ).status_code,
            422,
        )

    def test_leaderboard_uses_percentage_and_friday_to_friday_dates(self):
        self.database.rpc_results["get_weekly_leaderboard"] = [
            {
                "anonymous_alias": "Upleveler 1",
                "week_start": "2027-01-01",
                "completed_tasks": 2,
                "total_tasks": 3,
                "commitment_score": 66.7,
            }
        ]
        self.database.rpc_results["get_my_weekly_history"] = [
            {
                "week_start": "2027-01-01",
                "completed_tasks": 2,
                "total_tasks": 3,
                "commitment_score": 66.7,
            }
        ]
        self.database.rpc_results["get_weekly_leaderboard_archive"] = []
        with patch("main.active_week_start", return_value=date(2027, 1, 1)):
            board = self.client.get("/leaderboard").json()
            history = self.client.get("/leaderboard/history").json()
            archive = self.client.get("/leaderboard/archive").json()

        self.assertEqual(board["week_start"], "2027-01-01")
        self.assertEqual(board["week_end"], "2027-01-08")
        self.assertEqual(board["entries"][0]["total_tasks"], 3)
        self.assertEqual(board["entries"][0]["commitment_score"], 66.7)
        self.assertNotIn("resolved_tasks", board["entries"][0])
        self.assertEqual(history[0]["total_tasks"], 3)
        self.assertEqual(archive, [])

    def test_reflections_are_private_readable_and_scheduler_protected(self):
        self.database.tables["daily_reflections"].append(
            {
                "id": 1,
                "reflection_date": "2027-01-02",
                "text": "Keep showing up.",
                "source": "Original reflection",
                "is_original": True,
            }
        )
        with (
            patch.dict("os.environ", {"SCHEDULER_SECRET": "test-secret"}),
            patch("main.app_today", return_value=date(2027, 1, 2)),
        ):
            self.assertEqual(self.client.get("/reflections/today").json()["text"], "Keep showing up.")
            self.assertEqual(len(self.client.get("/reflections").json()), 1)
            unauthorized = self.client.post(
                "/internal/reflections",
                json={"reflection": "Another thought."},
                headers={"X-Scheduler-Secret": "wrong"},
            )
            self.assertEqual(unauthorized.status_code, 401)

            saved = self.client.post(
                "/internal/reflections",
                json={"reflection": "A new thought."},
                headers={"X-Scheduler-Secret": "test-secret"},
            )
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json()["reflection_date"], "2027-01-02")

    def test_reflection_generation_is_idempotent(self):
        with (
            patch.dict("os.environ", {"SCHEDULER_SECRET": "test-secret"}),
            patch("main.app_today", return_value=date(2027, 1, 3)),
            patch("main.ai_completion", return_value="An original reflection.") as completion,
        ):
            first = self.client.post(
                "/internal/reflections/generate",
                headers={"X-Scheduler-Secret": "test-secret"},
            )
            second = self.client.post(
                "/internal/reflections/generate",
                headers={"X-Scheduler-Secret": "test-secret"},
            )

        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json(), second.json())
        self.assertEqual(completion.call_count, 1)

    def test_private_endpoints_require_authentication(self):
        main.app.dependency_overrides.clear()
        unauthenticated_client = TestClient(main.app)
        self.assertEqual(unauthenticated_client.get("/predictions").status_code, 401)


class MemoryDatabase:
    def __init__(self):
        self.tables = {
            "predictions": [],
            "profiles": [],
            "daily_reflections": [],
        }
        self.rpc_results = {}

    def table(self, name):
        return MemoryQuery(self, name)

    def rpc(self, name, params):
        self.last_rpc = (name, params)
        return MemoryRpc(self.rpc_results.get(name, []))


class MemoryRpc:
    def __init__(self, data):
        self.data = data

    def execute(self):
        return SimpleNamespace(data=self.data)


class MemoryQuery:
    def __init__(self, database, table_name):
        self.database = database
        self.table_name = table_name
        self.operation = ""
        self.values = None
        self.filters = {}
        self.lower_bounds = {}
        self.columns = "*"
        self.ordering = None
        self.limit_value = None
        self.conflict_column = None
        self.ignore_duplicates = False

    def select(self, columns):
        self.operation = "select"
        self.columns = columns
        return self

    def insert(self, values):
        self.operation = "insert"
        self.values = values
        return self

    def update(self, values):
        self.operation = "update"
        self.values = values
        return self

    def upsert(self, values, on_conflict=None, ignore_duplicates=False):
        self.operation = "upsert"
        self.values = values
        self.conflict_column = on_conflict
        self.ignore_duplicates = ignore_duplicates
        return self

    def delete(self):
        self.operation = "delete"
        return self

    def eq(self, column, value):
        self.filters[column] = value
        return self

    def gte(self, column, value):
        self.lower_bounds[column] = value
        return self

    def order(self, column, desc=False):
        self.ordering = (column, desc)
        return self

    def limit(self, value):
        self.limit_value = value
        return self

    def execute(self):
        rows = self.database.tables[self.table_name]
        if self.operation == "insert":
            inserted = self._with_defaults(self.values)
            rows.append(inserted)
            return SimpleNamespace(data=[inserted])

        if self.operation == "upsert":
            conflict = self.conflict_column or ("reflection_date" if self.table_name == "daily_reflections" else "user_id")
            existing = next((row for row in rows if row.get(conflict) == self.values.get(conflict)), None)
            if existing and self.ignore_duplicates:
                return SimpleNamespace(data=[])
            if existing:
                existing.update(self.values)
                return SimpleNamespace(data=[existing])
            inserted = self._with_defaults(self.values)
            rows.append(inserted)
            return SimpleNamespace(data=[inserted])

        matches = [
            row for row in rows
            if all(row.get(column) == value for column, value in self.filters.items())
            and all(str(row.get(column, "")) >= str(value) for column, value in self.lower_bounds.items())
        ]
        if self.operation == "update":
            for row in matches:
                row.update(self.values)
            return SimpleNamespace(data=matches)
        if self.operation == "delete":
            self.database.tables[self.table_name] = [row for row in rows if row not in matches]
            return SimpleNamespace(data=matches)
        if self.ordering:
            column, desc = self.ordering
            matches.sort(key=lambda row: row.get(column), reverse=desc)
        if self.limit_value is not None:
            matches = matches[:self.limit_value]
        if self.columns != "*":
            selected = self.columns.split(",")
            matches = [
                {column: row[column] for column in selected if column in row}
                for row in matches
            ]
        return SimpleNamespace(data=matches)

    def _with_defaults(self, values):
        row = dict(values)
        row.setdefault("id", len(self.database.tables[self.table_name]) + 1)
        row.setdefault("created_at", "2027-01-01T12:00:00+00:00")
        if self.table_name == "predictions":
            row.setdefault("outcome", "pending")
            row.setdefault("ai_challenge", None)
        return row


if __name__ == "__main__":
    unittest.main()
