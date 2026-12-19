/**
 * LoginOverlay.ts — Scenario 6: the player's workstation screen, with Daniel
 * standing behind (CLAUDE.md Section 8.7).
 *
 * Views:
 *   screen  "Pantry door release: log in, then enter the 3-digit code", with a
 *           username and a password field, and the conversation beside it
 *   cut     the overlay is hidden for a moment while the camera shows what
 *           Daniel can see from where he stands
 *
 * Clicking the password field is the moment Daniel says "Go on, type lah"
 * (DAN_03) and the player must decide what to do. The field is a button that
 * LOOKS like an input: nothing can be typed, so no real password can be entered.
 */
import { el } from "../../ui/dom";
import type { NodeDef, ScenarioDef } from "../types";
import { BaseOverlay } from "./BaseOverlay";
import { ConversationPanel, type ConversationContent } from "./ConversationPanel";

interface LoginContent extends ConversationContent {
  title: string;
  instruction: string;
  usernameLabel: string;
  username: string;
  passwordLabel: string;
  passwordHint: string;
}

export class LoginOverlay extends BaseOverlay {
  private readonly conversation: ConversationPanel;

  constructor(parent: HTMLElement, scenario: ScenarioDef) {
    super(parent, scenario, "device-laptop");
    const content = scenario.content as LoginContent;
    this.conversation = new ConversationPanel(content);

    // ------------------------------------------------------------ the screen
    const screen = el("div", "login-screen");
    const username = el("div", "login-field");
    username.append(
      el("span", "login-label", content.usernameLabel),
      el("span", "login-value", content.username),
    );

    const password = el("div", "login-field");
    const passwordField = el("button", "login-password");
    passwordField.type = "button";
    passwordField.setAttribute("aria-label", content.passwordLabel);
    passwordField.setAttribute("aria-describedby", "login-hint");
    password.append(el("span", "login-label", content.passwordLabel), passwordField);
    this.registerControl("password-focus", passwordField);

    const hint = el("p", "screen-note", content.passwordHint);
    hint.id = "login-hint";

    screen.append(
      el("h2", "", content.title),
      el("p", "login-instruction", content.instruction),
      username,
      password,
      hint,
    );

    const layout = el("div", "login-layout");
    layout.append(screen, this.conversation.element);
    this.device.append(layout);
  }

  presentNode(node: NodeDef): Promise<void> {
    // During the camera cut the whole overlay steps out of the way.
    this.root.classList.toggle("is-cut", node.view === "cut");
    this.refreshAnchors();
    return Promise.resolve();
  }

  override lineSpoken(voiceId: string): void {
    this.conversation.addVoiceLine(voiceId);
    this.refreshAnchors();
  }

  override playerSaid(text: string): void {
    this.conversation.addPlayerLine(text);
  }
}
