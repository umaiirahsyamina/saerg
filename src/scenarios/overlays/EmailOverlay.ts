/**
 * EmailOverlay.ts — Scenario 1: the "NexMail" client on the laptop, and the
 * fake "Nexora Staff Portal" page (CLAUDE.md Section 8.2).
 *
 * Mail view:   inbox list on the left, the open email on the right, and a
 *              toolbar with Report Phishing and Delete.
 * Portal view: a browser page at the lookalike address with email and
 *              password fields, Log in and Close.
 *
 * The player's choices are made with the real controls: the two toolbar
 * buttons, the email's "Re-verify my account" button, and the portal's two
 * buttons. scenarios.json says which control belongs to which option.
 *
 * Privacy: the portal's fields can NOT be typed in. Clicking one fills in a
 * made-up address and dots, so no participant can enter a real password.
 */
import { el } from "../../ui/dom";
import type { NodeDef, ScenarioDef } from "../types";
import { BaseOverlay } from "./BaseOverlay";

interface EmailDef {
  id: string;
  /** True for the phishing email: only this one has the scenario's controls and red flags. */
  scenarioEmail?: boolean;
  unread?: boolean;
  fromName: string;
  fromAddress: string;
  subject: string;
  time: string;
  greeting: string;
  body: string[];
  signoff: string[];
  cta?: { label: string; url: string };
}

interface EmailContent {
  app: string;
  account: string;
  labels: {
    inbox: string;
    report: string;
    delete: string;
    from: string;
    subject: string;
    noSelection: string;
    linkPreview: string;
  };
  emails: EmailDef[];
  portal: {
    title: string;
    url: string;
    heading: string;
    emailLabel: string;
    passwordLabel: string;
    login: string;
    close: string;
  };
}

export class EmailOverlay extends BaseOverlay {
  private readonly content: EmailContent;
  private readonly mailView = el("div", "mail");
  private readonly portalView = el("div", "portal");
  private readonly reading = el("article", "mail-reading");
  private readonly linkPreview = el("div", "mail-link-preview");
  private readonly inboxButtons = new Map<string, HTMLButtonElement>();
  private readonly reportButton = el("button", "mail-tool");
  private readonly deleteButton = el("button", "mail-tool");
  private openEmailId: string | null = null;
  /** True while the current node offers the toolbar actions. */
  private get scenarioEmailOpen(): boolean {
    return (
      this.content.emails.find((email) => email.id === this.openEmailId)?.scenarioEmail === true
    );
  }

  /** @param flagsTitle optional heading for the side list (the tutorial uses its own). */
  constructor(parent: HTMLElement, scenario: ScenarioDef, flagsTitle?: string) {
    super(parent, scenario, "device-laptop", flagsTitle);
    this.content = scenario.content as EmailContent;
    this.buildMail();
    this.buildPortal();
    this.device.append(this.mailView, this.portalView);
    this.portalView.hidden = true;
  }

  presentNode(node: NodeDef): Promise<void> {
    const showPortal = node.view === "portal";
    this.portalView.hidden = !showPortal;
    this.mailView.hidden = showPortal;
    this.refreshAnchors();
    if (showPortal) {
      this.portalView.querySelector<HTMLElement>("h2")?.focus();
    }
    return Promise.resolve();
  }

  override setOptions(...args: Parameters<BaseOverlay["setOptions"]>): void {
    super.setOptions(...args);
    this.updateToolbar();
  }

  // --------------------------------------------------------------- mail view

  private buildMail(): void {
    const labels = this.content.labels;

    const bar = el("header", "mail-bar");
    bar.append(el("strong", "", this.content.app), el("span", "", this.content.account));

    const toolbar = el("div", "mail-toolbar");
    this.reportButton.type = "button";
    this.reportButton.textContent = labels.report;
    this.deleteButton.type = "button";
    this.deleteButton.textContent = labels.delete;
    toolbar.append(this.reportButton, this.deleteButton);
    this.registerControl("email-report", this.reportButton);
    this.registerControl("email-delete", this.deleteButton);

    const inbox = el("nav", "mail-inbox");
    inbox.setAttribute("aria-label", labels.inbox);
    inbox.append(el("h2", "", labels.inbox));
    for (const email of this.content.emails) {
      const row = el("button", email.unread ? "mail-row is-unread" : "mail-row");
      row.type = "button";
      row.append(
        el("span", "mail-row-from", email.fromName),
        el("span", "mail-row-time", email.time),
        el("span", "mail-row-subject", email.subject),
      );
      row.addEventListener("click", () => this.openEmail(email.id));
      this.inboxButtons.set(email.id, row);
      inbox.append(row);
    }

    this.reading.append(el("p", "mail-empty", labels.noSelection));
    this.linkPreview.hidden = true;

    const body = el("div", "mail-body");
    body.append(inbox, this.reading);
    this.mailView.append(bar, toolbar, body, this.linkPreview);
  }

  private openEmail(emailId: string): void {
    const email = this.content.emails.find((entry) => entry.id === emailId);
    if (!email) {
      return;
    }
    this.openEmailId = emailId;
    const labels = this.content.labels;
    const isScenario = email.scenarioEmail === true;
    /** Only the phishing email's parts get ids, so only they can be red-flag anchors. */
    const anchorId = (id: string): string => (isScenario ? id : "");

    for (const [id, row] of this.inboxButtons) {
      row.classList.toggle("is-open", id === emailId);
    }
    this.inboxButtons.get(emailId)?.classList.remove("is-unread");

    const subject = el("h2", "mail-subject", email.subject);
    subject.id = anchorId("email-subject");

    const from = el("p", "mail-from");
    const address = el("span", "mail-address", `<${email.fromAddress}>`);
    address.id = anchorId("email-from-address");
    from.append(el("span", "mail-from-label", `${labels.from}: `), `${email.fromName} `, address);

    const greeting = el("p", "", email.greeting);
    greeting.id = anchorId("email-greeting");

    const paragraphs = email.body.map((paragraph, index) => {
      const element = el("p", "", paragraph);
      element.id = anchorId(`email-body-${index}`);
      return element;
    });

    this.reading.replaceChildren(subject, from, greeting, ...paragraphs);

    this.unregisterControl("email-cta");
    if (email.cta) {
      const cta = el("button", "mail-cta", email.cta.label);
      cta.type = "button";
      cta.id = anchorId("email-cta");
      // Like a real mail client: pointing at a link shows where it really goes.
      const url = email.cta.url;
      const showPreview = (): void => {
        this.linkPreview.textContent = `${labels.linkPreview} ${url}`;
        this.linkPreview.hidden = false;
      };
      const hidePreview = (): void => {
        this.linkPreview.hidden = true;
      };
      cta.addEventListener("mouseenter", showPreview);
      cta.addEventListener("focus", showPreview);
      cta.addEventListener("mouseleave", hidePreview);
      cta.addEventListener("blur", hidePreview);
      this.reading.append(cta);
      if (isScenario) {
        this.registerControl("email-cta", cta);
      }
    }
    this.reading.append(...email.signoff.map((line) => el("p", "mail-signoff", line)));

    this.linkPreview.hidden = true;
    this.updateToolbar();
    this.refreshAnchors();
  }

  /** Report and Delete act on the open email, and only the phishing email is part of the scenario. */
  private updateToolbar(): void {
    this.syncControls();
    if (!this.scenarioEmailOpen) {
      this.reportButton.disabled = true;
      this.deleteButton.disabled = true;
    }
  }

  // ------------------------------------------------------------- portal view

  private buildPortal(): void {
    const portal = this.content.portal;

    const addressBar = el("div", "portal-address");
    const url = el("span", "portal-url", portal.url);
    url.id = "portal-url";
    addressBar.append(url);

    const page = el("div", "portal-page");
    const heading = el("h2", "", portal.title);
    heading.tabIndex = -1;

    /** A field that fills itself with made-up text and cannot be typed in. */
    const fakeField = (labelText: string, type: string, fakeValue: string): HTMLElement => {
      const label = el("label", "portal-field");
      const input = el("input");
      input.type = type;
      input.readOnly = true;
      input.autocomplete = "off";
      input.addEventListener("focus", () => (input.value = fakeValue));
      label.append(el("span", "", labelText), input);
      return label;
    };

    const login = el("button", "portal-button", portal.login);
    login.type = "button";
    const close = el("button", "portal-button", portal.close);
    close.type = "button";
    this.registerControl("portal-login", login);
    this.registerControl("portal-close", close);

    const buttons = el("div", "portal-buttons");
    buttons.append(close, login);
    page.append(
      heading,
      el("p", "", portal.heading),
      fakeField(portal.emailLabel, "text", this.content.account),
      fakeField(portal.passwordLabel, "password", "nexora-intern"),
      buttons,
    );
    this.portalView.append(addressBar, page);
  }
}
