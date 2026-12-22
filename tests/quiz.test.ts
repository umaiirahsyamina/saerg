import { describe, expect, it } from "vitest";

import { QuizRun, type QuizForm, type QuizItem } from "../src/core/Quiz";
import { isValidParticipantName, Session, susScore } from "../src/core/Session";
import quizJson from "../src/data/quiz.json";
import surveyJson from "../src/data/survey.json";
import voiceJson from "../src/data/voice.json";
import { IDS } from "./helpers";

const forms = quizJson.forms as Record<string, QuizForm>;

/** Three tiny items for testing the engine itself. */
const ITEMS: QuizItem[] = [
  { id: "T1", attack: "phishing", question: "Q1", options: ["a", "b", "c"], answer: 1 },
  { id: "T2", attack: "baiting", question: "Q2", options: ["a", "b", "c"], answer: 0 },
  { id: "T3", attack: "vishing", question: "Q3", options: ["a", "b", "c"], answer: 2 },
];

describe("QuizRun", () => {
  it("shows the items one at a time, in order", () => {
    const run = new QuizRun("A", ITEMS);
    expect(run.current?.id).toBe("T1");
    run.answer(0);
    expect(run.current?.id).toBe("T2");
    expect(run.answered).toBe(1);
    expect(run.total).toBe(3);
  });

  it("stores every answer and counts the score", () => {
    const run = new QuizRun("A", ITEMS);
    run.answer(1); // correct
    run.answer(2); // wrong
    run.answer(2); // correct
    expect(run.isComplete).toBe(true);
    expect(run.current).toBeNull();
    expect(run.result()).toEqual({
      form: "A",
      score: 2,
      total: 3,
      answers: [
        { itemId: "T1", attack: "phishing", selected: 1, correct: true },
        { itemId: "T2", attack: "baiting", selected: 2, correct: false },
        { itemId: "T3", attack: "vishing", selected: 2, correct: true },
      ],
    });
  });

  it("has no result until every item is answered", () => {
    const run = new QuizRun("A", ITEMS);
    run.answer(1);
    expect(() => run.result()).toThrow();
  });

  it("rejects an option that does not exist", () => {
    const run = new QuizRun("A", ITEMS);
    expect(() => run.answer(3)).toThrow();
    expect(() => run.answer(-1)).toThrow();
    expect(() => run.answer(1.5)).toThrow();
    expect(run.answered).toBe(0);
  });

  it("rejects answers after the quiz is complete", () => {
    const run = new QuizRun("A", ITEMS);
    ITEMS.forEach(() => run.answer(0));
    expect(() => run.answer(0)).toThrow();
  });
});

describe("quiz.json", () => {
  it("is marked as a draft for the researcher to replace", () => {
    expect(quizJson.status).toMatch(/^DRAFT/);
  });

  for (const formId of ["A", "B"]) {
    describe(`Form ${formId}`, () => {
      const items = forms[formId].items;

      it("has 12 items", () => {
        expect(items).toHaveLength(12);
      });

      it("has exactly 2 items for each of the six attack types", () => {
        for (const attack of IDS) {
          const count = items.filter((item) => item.attack === attack).length;
          expect(count, attack).toBe(2);
        }
      });

      it("gives every item a unique ID, 4 options and a valid answer", () => {
        expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
        for (const item of items) {
          expect(item.options, item.id).toHaveLength(4);
          expect(new Set(item.options).size, item.id).toBe(4);
          expect(item.answer, item.id).toBeGreaterThanOrEqual(0);
          expect(item.answer, item.id).toBeLessThan(4);
        }
      });

      it("keeps every item short enough to read at a glance", () => {
        for (const item of items) {
          expect(item.question.length, item.id).toBeLessThanOrEqual(110);
          for (const option of item.options) {
            expect(option.length, `${item.id}: ${option}`).toBeLessThanOrEqual(60);
          }
        }
      });

      it("does not always put the correct answer in the same position", () => {
        const positions = new Set(items.map((item) => item.answer));
        expect(positions.size).toBe(4);
      });
    });
  }

  it("keeps the two forms parallel: the same attack at each position", () => {
    const attacksA = forms.A.items.map((item) => item.attack);
    const attacksB = forms.B.items.map((item) => item.attack);
    expect(attacksB).toEqual(attacksA);
  });
});

describe("survey.json", () => {
  it("has the 10 SUS items on a 1 to 5 scale", () => {
    expect(surveyJson.sus.items).toHaveLength(10);
    expect(surveyJson.scale).toMatchObject({ min: 1, max: 5 });
  });

  it("has the two open questions from the specification", () => {
    expect(surveyJson.open.map((question) => question.text)).toEqual([
      "What was most useful?",
      "What was confusing?",
    ]);
  });

  it("marks the MEEGA+ items as placeholders", () => {
    expect(surveyJson.meega.status).toMatch(/^PLACEHOLDER/);
    expect(surveyJson.meega.items.length).toBeGreaterThan(0);
  });
});

describe("voice.json", () => {
  it("has all 33 voice lines with a speaker, file and subtitle", () => {
    const lines = Object.entries(voiceJson.lines);
    expect(lines).toHaveLength(33);
    for (const [id, line] of lines) {
      expect(line.file, id).toBe(`${id}.mp3`);
      expect(line.speaker.length, id).toBeGreaterThan(0);
      expect(line.subtitle.length, id).toBeGreaterThan(0);
    }
  });

  it("points every line at an audio file that exists", () => {
    const files = new Set(Object.keys(import.meta.glob("../public/assets/audio/voice/*")));
    for (const [id, line] of Object.entries(voiceJson.lines)) {
      expect(files.has(`../public/assets/audio/voice/${line.file}`), id).toBe(true);
    }
  });
});

describe("participant name", () => {
  it("accepts names of 2 to 40 characters", () => {
    for (const name of [
      "Aina",
      "Nur Aina binti Ahmad",
      "Muthu a/l Raju",
      "Siti 'Ain",
      "Tan Wei-Ming",
      "  Jo  ",
      "TEST01",
      "Zoë",
    ]) {
      expect(isValidParticipantName(name), name).toBe(true);
    }
  });

  it("rejects anything else", () => {
    for (const name of [
      "",
      "A",
      "1Aina",
      "name@mail.com",
      "Aina_Tan",
      "<script>",
      "a".repeat(41),
    ]) {
      expect(isValidParticipantName(name), name).toBe(false);
    }
  });
});

describe("Session", () => {
  it("stores the tidied name and takes a random session ID on consent", () => {
    const session = new Session();
    expect(session.hasConsented).toBe(false);
    session.start("  Nur   Aina ", () => "random-id");
    expect(session.participantCode).toBe("Nur Aina");
    expect(session.sessionId).toBe("random-id");
    expect(session.hasConsented).toBe(true);
  });

  it("refuses to start with a badly formatted name", () => {
    const session = new Session();
    expect(() => session.start("!!", () => "id")).toThrow();
    expect(session.hasConsented).toBe(false);
  });
});

describe("susScore", () => {
  it("is 100 for the best possible answers", () => {
    expect(susScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 1])).toBe(100);
  });

  it("is 0 for the worst possible answers", () => {
    expect(susScore([1, 5, 1, 5, 1, 5, 1, 5, 1, 5])).toBe(0);
  });

  it("is 50 when every statement is rated 3", () => {
    expect(susScore(Array(10).fill(3))).toBe(50);
  });

  it("matches a worked example", () => {
    // Odd items: (4-1)+(5-1)+(3-1)+(4-1)+(5-1) = 16. Even items: (5-2)+(5-1)+(5-3)+(5-2)+(5-1) = 16.
    expect(susScore([4, 2, 5, 1, 3, 3, 4, 2, 5, 1])).toBe(80);
  });

  it("is null for incomplete or invalid ratings", () => {
    expect(susScore([5, 1, 5])).toBeNull();
    expect(susScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 6])).toBeNull();
    expect(susScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 0])).toBeNull();
  });
});
