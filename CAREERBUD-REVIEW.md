# CareerBud product and implementation review

Decision record · 1 December 2026 · Sankofa Digital Studio

## Executive decision

Build CareerBud around a single repeatable task: turn a South African vacancy or workplace placement into a credible application, then track the outcome. Keep qualification-first learner applications, experience-first professional applications, local drafts, and STAR interview practice. The useful distinction is the way these pieces support South African placement and hiring conversations. Its value to applicants and institutions still needs to be measured.

## Product comparison

| Product | What its published workflow supports | Implication for CareerBud |
| --- | --- | --- |
| Teal | Job tracking, tailored resumes, job-description matching, and follow-up organisation | Tracking and matching are established features. Keep the tracking workflow compact and label text matches accurately. |
| Huntr | Application packets, tailored resumes, cover letters, and job-stage tracking | Keep each target’s letter, evidence, and outcomes together. Preserve evidence while clearing target-specific text when copying a draft. |
| CareerBud | Browser-local CVs, letters, STAR practice, and pathways for South African learners and professionals | Validate whether qualification-first and workplace placement guidance makes applications easier to complete and review. |

Sources: [Teal workflow](https://www.tealhq.com/how-it-works), [Teal job tracker](https://www.tealhq.com/tools/job-tracker), and [Huntr application packets](https://help.huntr.co/en/articles/14367332-application-hub-and-packets).

## Highest priority gaps

| Lens | Before | Implemented |
| --- | --- | --- |
| Design and usability | A fixed-height editor, dense controls and vertically stacked previews | An editorial landing page, native disclosures, compact draft tools and swipeable document previews with arrow controls |
| Recruitment and hiring managers | Employer examples and ready-made career claims entered as draft data | Blank starter drafts, the advertised role title, visible coverage gaps and a next step focused on the employer and evidence |
| Editorial quality | Keyword suggestions could insert claims directly. Internal notes appeared inside the CV. | Visible term matches with no insert action. The CV excludes internal review notes. Track and pathway changes preserve candidate text. |
| Placement and conversion | Offer and placement shared one stage. Progress lacked a disclosed denominator. | Separate recorded submissions, interviews, offers and placements. Rates use explicitly recorded submissions. |

## Design decisions and tradeoffs

- **Viability.** Competing on generic CV generation or the number of applications sent offers little differentiation. Pilot the current workflow with a TVET placement coordinator and hiring reviewers who can evaluate whether the output is specific, readable and credible.
- **Feasibility.** The existing static app and local storage support the redesign without accounts, a database, or a job-feed integration. Local data is tied to a browser and there is no institution-wide reporting. Keep full application history and cross-device recovery as separate investments.
- **Usability.** Accordions reduce noise. A visible next step and document previews keep important actions findable. Filled sections open when a draft loads and can still be collapsed. Keep navigation controls available alongside swipe.
- **Recruitment quality.** A mention in draft text is a cue for review. Recruiters and hiring managers still need evidence of what the candidate did. For management roles, look for team scope, decision authority and results. For learner roles, look for the qualification, current workplace-learning eligibility and supervised practical evidence.

## Outcome measurement

CareerBud reports interview, offer and placement milestones against unique applications explicitly recorded as Submitted in the current browser. Earlier combined offer or placement records remain available as legacy status and are excluded unless the user records the individual milestones. This is an all-time local view and incomplete or open applications can depress rates. It is not a cohort comparison or evidence of uplift.

For a pilot, measure draft-to-submission completion, time to submission, and placement within 60 days for each submission cohort. Report counts beside rates and review learner and professional cohorts separately. Ask reviewers to score role targeting, evidence, clarity and readiness. Changes in conversion should be interpreted alongside role mix, evidence quality and time since submission.

## Facilitator guide for learner career preparation

This is a job application exercise for WIL, learnerships, apprenticeships and entry-level work. It uses the learner’s existing qualification and placement requirements.

1. **Read the advert together.** Say “Underline what the employer needs and circle the deadline. Tell me which requirement you can already prove.” Ask the learner to explain each requirement in their own words. This checks comprehension before writing.
2. **Work through one example.** Say “Tell me about something you personally did in class, during workplace training or while volunteering. What was the task? What did you do? What happened?” Use STAR to organise the answer. This helps the learner name actions that a hiring manager can verify.
3. **Reframe and rehearse.** Say “If your first thought is ‘I have nothing to offer,’ write it down. Name one fact that supports it and one fact that challenges it. Now write a balanced alternative you can support.” This CBT-informed exercise combines reflection with a small behaviour experiment. Practise the answer aloud once, then revise one sentence.
4. **Mark one response.** Use the existing mock interview feedback and the practice rubric as prompts. Check for a clear situation, the learner’s own action and a result. If the action is vague, ask them to explain one thing they actually did. If the result is vague, ask what changed or who observed the work. Avoid inventing numbers.
5. **Review before submission.** Open the CV and letter, check contact details, employer name and role title, and verify that no earlier employer or example text remains. CareerBud flags some known employer names and exact starter wording. Have the learner check the original advert and the final PDF as a second pass.

## Verification scope

Browser flow checks cover fresh and saved drafts, accordion state, document navigation, outcome tracking, legacy import and the reference portals. Mobile layouts can be verified with viewport and touch emulation. Physical iOS and Android device testing and real hiring outcomes are separate validation steps.
