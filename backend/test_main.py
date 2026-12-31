import unittest
from datetime import date, datetime
from types import SimpleNamespace
from unittest.mock import patch
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError

import main
from main import (
    ChatInput,
    PredictionCreate,
    active_week_start,
    calculate_stats,
    chat_provider_enabled,
    ollama_completion,
    require_chat_provider,
    week_start_for_check_date,
)


class PredictionValidationTests(unittest.TestCase):
    def test_prediction_requires_confidence_between_50_and_100(self):
        with self.assertRaises(ValidationError):
            PredictionCreate(
                prediction="Read a chapter",
                confidence=49,
                check_date=date(2027, 1, 1),
                task_category="Mental",
            )

    def test_prediction_rejects_blank_task(self):
        with self.assertRaises(ValidationError):
            PredictionCreate(
                prediction="  ",
                confidence=75,
                check_date=date(2027, 1, 1),
                task_category="Mental",
            )

    def test_prediction_rejects_unknown_category(self):
        with self.assertRaises(ValidationError):
            PredictionCreate(
                prediction="Read a chapter",
                confidence=75,
                check_date=date(2027, 1, 1),
                task_category="Other",
            )

    def test_chat_rejects_blank_message(self):
        with self.assertRaises(ValidationError):
            ChatInput(message="  ")

    def test_stats_return_zeroes_when_nothing_is_finished(self):
        self.assertEqual(
            calculate_stats([{"outcome": "pending", "confidence": 80}]),
            {
                "total": 1,
                "pending": 1,
                "right": 0,
                "wrong": 0,
                "accuracy": 0.0,
                "average_confidence": 0.0,
            },
        )

    def test_stats_use_only_finished_predictions_for_score_and_confidence(self):
        result = calculate_stats(
            [
                {"outcome": "right", "confidence": 80},
                {"outcome": "wrong", "confidence": 60},
                {"outcome": "pending", "confidence": 100},
            ]
        )
        self.assertEqual(result["total"], 3)
        self.assertEqual(result["accuracy"], 50.0)
        self.assertEqual(result["average_confidence"], 70.0)

    def test_cloud_ai_completion_uses_server_api_key_for_task_ai(self):
        response = SimpleNamespace(
            raise_for_status=lambda: None,
            json=lambda: {"choices": [{"message": {"content": "Task challenge"}}]},
        )
        with (
            patch.dict(
                "os.environ",
                {
                    "AI_PROVIDER": "api",
                    "AI_API_KEY": "server-only-key",
                    "AI_API_URL": "https://ai.example.test/chat",
                    "AI_MODEL": "test-model",
                },
            ),
            patch("main.httpx.post", return_value=response) as post,
        ):
            result = main.ai_completion([{"role": "user", "content": "Task"}])

        self.assertEqual(result, "Task challenge")
        self.assertEqual(post.call_args.args[0], "https://ai.example.test/chat")
        self.assertEqual(post.call_args.kwargs["headers"]["Authorization"], "Bearer server-only-key")
        self.assertEqual(post.call_args.kwargs["json"]["model"], "test-model")

    def test_week_rolls_over_on_friday_evening_in_configured_timezone(self):
        friday_before_reset = datetime(2027, 1, 1, 17, 59, tzinfo=ZoneInfo("Asia/Karachi"))
        friday_after_reset = datetime(2027, 1, 1, 18, 0, tzinfo=ZoneInfo("Asia/Karachi"))
        with patch.dict("os.environ", {"APP_TIMEZONE": "Asia/Karachi", "WEEK_RESET_TIME": "18:00"}):
            self.assertEqual(active_week_start(friday_before_reset), date(2026, 12, 25))
            self.assertEqual(active_week_start(friday_after_reset), date(2027, 1, 1))
            self.assertEqual(
                active_week_start(datetime(2027, 1, 8, 17, 59, tzinfo=ZoneInfo("Asia/Karachi"))),
                date(2027, 1, 1),
            )
            self.assertEqual(
                active_week_start(datetime(2027, 1, 8, 18, 0, tzinfo=ZoneInfo("Asia/Karachi"))),
                date(2027, 1, 8),
            )

    def test_check_dates_map_to_friday_boundary_for_seven_day_cycle(self):
        expected_week_start = date(2027, 1, 1)
        for check_date in (
            date(2027, 1, 2),
            date(2027, 1, 3),
            date(2027, 1, 7),
            date(2027, 1, 8),
        ):
            with self.subTest(check_date=check_date):
                self.assertEqual(week_start_for_check_date(check_date), expected_week_start)
        self.assertEqual(
            week_start_for_check_date(date(2027, 1, 9)),
            date(2027, 1, 8),
        )

    def test_invalid_week_reset_is_reported(self):
        with patch.dict("os.environ", {"APP_TIMEZONE": "Asia/Karachi", "WEEK_RESET_TIME": "not-a-time"}):
            with self.assertRaises(HTTPException) as error:
                active_week_start(datetime(2027, 1, 1, 18, 0, tzinfo=ZoneInfo("Asia/Karachi")))
        self.assertEqual(error.exception.status_code, 503)


class AiProviderTests(unittest.TestCase):
    def test_ollama_completion_uses_local_endpoint_without_cloud_api(self):
        response = SimpleNamespace(
            raise_for_status=lambda: None,
            json=lambda: {"message": {"content": "Local reply"}},
        )
        with (
            patch.dict(
                "os.environ",
                {
                    "OLLAMA_URL": "http://localhost:11434/",
                    "OLLAMA_MODEL": "qwen2.5:0.5b",
                    "AI_API_KEY": "must-not-be-used",
                },
            ),
            patch("main.httpx.post", return_value=response) as post,
        ):
            result = ollama_completion([{"role": "user", "content": "Hello"}], max_tokens=88)

        self.assertEqual(result, "Local reply")
        self.assertEqual(post.call_args.args[0], "http://localhost:11434/api/chat")
        request_body = post.call_args.kwargs["json"]
        self.assertEqual(request_body["model"], "qwen2.5:0.5b")
        self.assertFalse(request_body["stream"])
        self.assertFalse(request_body["think"])
        self.assertEqual(request_body["options"]["num_predict"], 88)

    def test_ollama_rejects_empty_reply(self):
        response = SimpleNamespace(
            raise_for_status=lambda: None,
            json=lambda: {"message": {"content": "  "}},
        )
        with patch("main.httpx.post", return_value=response):
            with self.assertRaises(RuntimeError):
                ollama_completion([{"role": "user", "content": "Hello"}])


class OptionalChatTests(unittest.TestCase):
    def setUp(self):
        main.app.dependency_overrides[main.current_user] = lambda: {"id": "user-1"}
        self.client = TestClient(main.app)

    def tearDown(self):
        main.app.dependency_overrides.clear()

    def test_chat_is_off_by_default_and_routes_are_blocked(self):
        with patch.dict("os.environ", {}, clear=True):
            self.assertEqual(self.client.get("/chat/status").json(), {"enabled": False})
            self.assertEqual(self.client.get("/chat").status_code, 405)
            self.assertEqual(self.client.get("/chat/memory").status_code, 404)
            self.assertEqual(
                self.client.post("/chat", json={"message": "Hello"}).status_code,
                404,
            )

    def test_chat_status_rejects_unknown_provider_configuration(self):
            with patch.dict("os.environ", {"CHAT_PROVIDER": "api"}):
                response = self.client.get("/chat/status")
            self.assertEqual(response.status_code, 503)

    def test_chat_can_only_be_enabled_with_ollama(self):
        with patch.dict("os.environ", {"CHAT_PROVIDER": "ollama"}):
            self.assertTrue(chat_provider_enabled())
            self.assertEqual(self.client.get("/chat/status").json(), {"enabled": True})
        with patch.dict("os.environ", {"CHAT_PROVIDER": "api"}):
            with self.assertRaises(HTTPException) as error:
                require_chat_provider()
        self.assertEqual(error.exception.status_code, 503)

    def test_chat_reply_uses_local_ollama_and_returns_device_memory(self):
        payload = {
            "message": "I finished my walk",
            "history": [{"role": "user", "content": "I planned a walk"}],
            "memory_summary": "Likes short walks",
            "messages_since_summary": 3,
        }
        with (
            patch.dict("os.environ", {"CHAT_PROVIDER": "ollama"}),
            patch("main.ollama_completion", return_value="Local reply") as local_completion,
            patch("main.ai_completion", side_effect=AssertionError("cloud API must not be called")),
        ):
            response = self.client.post("/chat", json=payload)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "reply": "Local reply",
                "memory_summary": "Likes short walks",
                "messages_since_summary": 4,
            },
        )
        self.assertEqual(local_completion.call_count, 1)
        messages = local_completion.call_args.args[0]
        self.assertIn("Likes short walks", messages[0]["content"])
        self.assertEqual(messages[1:], [
            {"role": "user", "content": "I planned a walk"},
            {"role": "user", "content": "I finished my walk"},
        ])

    def test_chat_memory_is_summarized_after_ten_local_messages(self):
        payload = {
            "message": "Another check-in",
            "history": [{"role": "assistant", "content": "You kept your promise."}],
            "memory_summary": "Previous habits",
            "messages_since_summary": 9,
        }
        with (
            patch.dict("os.environ", {"CHAT_PROVIDER": "ollama"}),
            patch("main.ollama_completion", side_effect=["Local reply", "Updated summary"]) as local_completion,
            patch("main.ai_completion", side_effect=AssertionError("cloud API must not be called")),
        ):
            response = self.client.post("/chat", json=payload)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(local_completion.call_count, 2)
        self.assertEqual(response.json()["memory_summary"], "Updated summary")
        self.assertEqual(response.json()["messages_since_summary"], 0)
        summary_prompt = local_completion.call_args_list[1].args[0][1]["content"]
        self.assertIn("Previous habits", summary_prompt)
        self.assertIn("Another check-in", summary_prompt)

    def test_chat_failure_does_not_call_cloud_ai_or_claim_server_persistence(self):
        with (
            patch.dict("os.environ", {"CHAT_PROVIDER": "ollama"}),
            patch("main.ollama_completion", side_effect=RuntimeError("Ollama is offline")),
            patch("main.ai_completion", side_effect=AssertionError("cloud API must not be called")),
        ):
            response = self.client.post("/chat", json={"message": "I need a reset"})

        self.assertEqual(response.status_code, 503)
        self.assertIn("remains on this device", response.json()["detail"])


if __name__ == "__main__":
    unittest.main()
