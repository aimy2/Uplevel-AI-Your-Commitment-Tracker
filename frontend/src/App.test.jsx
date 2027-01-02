import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDailySchedule } from "./dailySchedule";

const { mockAuth, mockSession } = vi.hoisted(() => {
  const session = {
    access_token: "test-token",
    user: { id: "user-1", user_metadata: { display_name: "Aiman" } },
  };
  return {
    mockSession: session,
    mockAuth: {
      getSession: vi.fn(),
      onAuthStateChange: vi.fn(),
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      resend: vi.fn(),
      signOut: vi.fn(),
    },
  };
});

vi.mock("./supabase", () => ({
  apiBaseUrl: "http://localhost:8000",
  configurationMissing: false,
  supabase: { auth: mockAuth },
}));

import App from "./App.jsx";

function appResponses(chatEnabled, taskRows = []) {
  return {
    "/profile": { display_name: "Aiman", share_weekly_score: false },
    "/chat/status": { enabled: chatEnabled },
    "/predictions": taskRows,
    "/stats": {
      total: 0,
      pending: 0,
      right: 0,
      wrong: 0,
      accuracy: 0,
      average_confidence: 0,
    },
    "/history": [],
    "/reflections": [],
    "/leaderboard": {
      entries: [],
      week_start: "2027-01-01",
      week_end: "2027-01-08",
      reset_time: "18:00",
      timezone: "Asia/Karachi",
    },
    "/leaderboard/history": [],
    "/leaderboard/archive": [],
  };
}

function mockApi(chatEnabled, { taskRows = [], challengeUnavailable = false } = {}) {
  const responses = appResponses(chatEnabled, taskRows);
  const requests = [];
  vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
    const route = new URL(url).pathname;
    const method = options.method || "GET";
    requests.push({ route, method, body: options.body ? JSON.parse(options.body) : null });
    let body;
    if (route === "/chat" && method === "POST") {
      body = {
        reply: "Local partner reply",
        memory_summary: "Local conversation summary",
        messages_since_summary: 1,
      };
    } else if (route === "/predictions" && method === "POST") {
      body = {
        ...requests[requests.length - 1].body,
        id: 1,
        outcome: "pending",
        ai_challenge: challengeUnavailable ? null : "Your alarm clock is already negotiating.",
        created_at: new Date().toISOString(),
      };
      if (challengeUnavailable) body.challenge_unavailable = true;
      const savedTask = { ...body };
      delete savedTask.challenge_unavailable;
      responses["/predictions"] = [savedTask];
    } else if (route.startsWith("/predictions/") && method === "PATCH") {
      const task = responses["/predictions"].find((row) => String(row.id) === route.split("/").at(-1));
      Object.assign(task, requests[requests.length - 1].body);
      body = task;
    } else {
      body = responses[route];
    }
    return {
      ok: true,
      status: 200,
      json: async () => body,
    };
  }));
  return requests;
}

describe("optional local chatbot UI", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    window.localStorage.clear();
    mockAuth.getSession.mockResolvedValue({ data: { session: mockSession }, error: null });
    mockAuth.signInWithPassword.mockResolvedValue({ data: {}, error: null });
    mockAuth.signUp.mockResolvedValue({ data: { session: null }, error: null });
    mockAuth.resend.mockResolvedValue({ error: null });
    mockAuth.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });
  });

  it("does not request or show chatbot history when chat is disabled", async () => {
    const requests = mockApi(false);
    render(<App />);

    await screen.findByRole("button", { name: "Daily quests" });

    expect(screen.queryByRole("button", { name: "AI partner" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Need a reset/)).not.toBeInTheDocument();
    expect(requests.some((request) => request.route === "/chat" || request.route === "/chat/memory")).toBe(false);
  });

  it("stores multiple chats and summaries locally without requesting cloud chat history", async () => {
    const requests = mockApi(true);
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "AI partner" }));
    const composer = await screen.findByRole("textbox", { name: "Message your AI partner" });
    fireEvent.change(composer, { target: { value: "I kept a promise" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(await screen.findByText("Local partner reply")).toBeInTheDocument();
    expect(requests).toContainEqual({
      route: "/chat",
      method: "POST",
      body: {
        message: "I kept a promise",
        history: [],
        memory_summary: "",
        messages_since_summary: 0,
      },
    });

    fireEvent.click(screen.getByRole("button", { name: "Start a new chat" }));
    expect(await screen.findByText(/What's on your mind, Aiman/)).toBeInTheDocument();
    expect(screen.queryByText("Local partner reply")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open chat: I kept a promise" }));
    expect(await screen.findByText("Local partner reply")).toBeInTheDocument();

    const storedChats = JSON.parse(window.localStorage.getItem("uplevel-ai:chat-sessions:user-1"));
    expect(storedChats).toHaveLength(2);
    expect(storedChats.find((chat) => chat.title === "I kept a promise").memorySummary).toBe("Local conversation summary");
    expect(requests.some((request) => request.route === "/chat/memory" || (request.route === "/chat" && request.method === "GET"))).toBe(false);
  });

  it("deletes a chat only from local storage", async () => {
    const requests = mockApi(true);
    vi.stubGlobal("confirm", vi.fn(() => true));
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "AI partner" }));
    await screen.findByRole("button", { name: "Delete chat: New chat" });
    const before = JSON.parse(window.localStorage.getItem("uplevel-ai:chat-sessions:user-1"));

    fireEvent.click(screen.getByRole("button", { name: "Delete chat: New chat" }));
    await waitFor(() => {
      const after = JSON.parse(window.localStorage.getItem("uplevel-ai:chat-sessions:user-1"));
      expect(after).toHaveLength(1);
      expect(after[0].id).not.toBe(before[0].id);
      expect(after[0].messages).toEqual([]);
    });
    expect(requests.some((request) => request.route === "/chat")).toBe(false);
  });

  it("creates a dated task with the selected category and displays its challenge", async () => {
    const requests = mockApi(false);
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "Add a quest" }));
    fireEvent.change(screen.getByLabelText("Task"), { target: { value: "Practice drawing" } });
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "Side Skill" } });
    fireEvent.click(screen.getByRole("button", { name: "Lock in promise" }));

    expect(await screen.findByText("Practice drawing")).toBeInTheDocument();
    expect(screen.getByText("Your alarm clock is already negotiating.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(await screen.findByText("DONE")).toBeInTheDocument();
    const expectedDate = getDailySchedule(new Date(), "Asia/Karachi").planningDate;
    expect(requests.find((request) => request.route === "/predictions" && request.method === "POST").body).toEqual({
      prediction: "Practice drawing",
      confidence: 75,
      check_date: expectedDate,
      task_category: "Side Skill",
    });
    expect(requests.find((request) => request.route === "/predictions/1" && request.method === "PATCH").body).toEqual({
      outcome: "right",
    });
  });

  it("shows the planning date and previous date check-in together", async () => {
    const schedule = getDailySchedule(new Date(), "Asia/Karachi");
    mockApi(false, {
      taskRows: [
        {
          id: 1,
          prediction: "Quest for the planning date",
          confidence: 75,
          check_date: schedule.planningDate,
          outcome: "pending",
          task_category: "Mental",
        },
        {
          id: 2,
          prediction: "Quest to check in on",
          confidence: 75,
          check_date: schedule.reviewDate,
          outcome: "pending",
          task_category: "Physical",
        },
      ],
    });
    render(<App />);

    expect(await screen.findByText("Quest for the planning date")).toBeInTheDocument();
    expect(screen.getByText("Quest to check in on")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Not done" })).toHaveLength(2);
  });

  it("shows when the local challenger is unavailable instead of claiming it replied", async () => {
    mockApi(false, { challengeUnavailable: true });
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "Add a quest" }));
    fireEvent.change(screen.getByLabelText("Task"), { target: { value: "Practice drawing" } });
    fireEvent.click(screen.getByRole("button", { name: "Lock in promise" }));

    expect(await screen.findByText("Challenger is offline for this one. Your task was still saved.")).toBeInTheDocument();
    expect(await screen.findByText("Quest saved. Your challenger is offline for now.")).toBeInTheDocument();
  });

  it("defaults signup leaderboard sharing off and submits the opt-in choice", async () => {
    mockAuth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "Create account" }));
    const sharing = await screen.findByRole("checkbox", { name: "Share my anonymous weekly score on the leaderboard" });
    expect(sharing).not.toBeChecked();
    fireEvent.click(sharing);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "hunter@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct-horse-battery" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Create account" }).at(-1));

    await waitFor(() => {
      expect(mockAuth.signUp).toHaveBeenCalledWith({
        email: "hunter@example.test",
        password: "correct-horse-battery",
        options: { data: { display_name: "", share_weekly_score: true } },
      });
    });
    fireEvent.click(await screen.findByRole("button", { name: "Resend confirmation email" }));

    await waitFor(() => {
      expect(mockAuth.resend).toHaveBeenCalledWith({
        type: "signup",
        email: "hunter@example.test",
      });
    });
    expect(screen.getByRole("button", { name: "No confirmation emails remaining" })).toBeDisabled();
  });

  it("offers up to two confirmation emails for an unconfirmed existing account", async () => {
    mockAuth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    mockAuth.signInWithPassword.mockResolvedValue({
      data: {},
      error: { code: "email_not_confirmed", message: "Email not confirmed" },
    });
    render(<App />);

    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "hunter@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct-horse-battery" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    fireEvent.click(await screen.findByRole("button", { name: "Resend confirmation email" }));
    await waitFor(() => expect(mockAuth.resend).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Resend confirmation email" }));
    await waitFor(() => expect(mockAuth.resend).toHaveBeenCalledTimes(2));

    expect(screen.getByRole("button", { name: "No confirmation emails remaining" })).toBeDisabled();
  });
});
