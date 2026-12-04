import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppPath } from '../../core/app-paths';

/*
 * Fill these in before going live. They show on the privacy notice, which
 * applicants agree to when they sign up and apply.
 */
/** When this notice last changed; update it with the text. */
export const PRIVACY_UPDATED = 'December 4, 2026';
/** The company that controls applicants' data. */
export const COMPANY_NAME = 'Trader Joes';
/**
 * An email that reaches the Data Protection Officer, or null to send
 * privacy requests through "Contact the hiring team" only.
 */
export const DPO_EMAIL: string | null = null;
/** Days to answer a privacy request; the law doesn't set one. */
export const REPLY_WORKING_DAYS = 15;
/** Months after the final decision before an unhired applicant is deleted. */
export const KEEP_MONTHS = 12;
/**
 * True on a paid Gemini plan, where Google doesn't train on what we send.
 * The free tier may use it and let reviewers read it.
 */
export const IS_GEMINI_PAID = false;

/**
 * The privacy notice applicants agree to when they sign up and apply
 * (Data Privacy Act of 2012, RA 10173). Public, linked from both forms.
 */
@Component({
  selector: 'app-privacy',
  imports: [RouterLink],
  templateUrl: './privacy.html',
  styleUrl: './privacy.scss',
})
export class Privacy {
  protected readonly updated = PRIVACY_UPDATED;
  protected readonly company = COMPANY_NAME;
  protected readonly dpoEmail = DPO_EMAIL;
  protected readonly replyDays = REPLY_WORKING_DAYS;
  protected readonly keepMonths = KEEP_MONTHS;
  protected readonly isGeminiPaid = IS_GEMINI_PAID;
  protected readonly careersPath = AppPath.CAREERS;
  /** The sections, for the contents list; ids match the headings. */
  protected readonly sections = [
    { id: 'who', title: 'Who we are' },
    { id: 'collect', title: 'What we collect' },
    { id: 'why', title: 'Why we use it' },
    { id: 'ai', title: 'AI fit score' },
    { id: 'share', title: 'Who can see it' },
    { id: 'protect', title: 'How we protect it' },
    { id: 'keep', title: 'How long we keep it' },
    { id: 'rights', title: 'Your rights' },
    { id: 'changes', title: 'Changes to this notice' },
  ];
  protected readonly myApplicationsPath = AppPath.MY_APPLICATIONS;

  /**
   * Scrolls to a section. A plain "#id" link would go to the home page,
   * because the app's base address is "/".
   */
  protected jump(event: Event, id: string): void {
    event.preventDefault();
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({
      behavior: reduce ? 'auto' : 'smooth',
      block: 'start',
    });
  }
}
