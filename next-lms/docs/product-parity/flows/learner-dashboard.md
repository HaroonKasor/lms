# Learner dashboard and my-learning flow

## Product flow

1. A signed-in learner arrives at a dashboard that first loads their learning states, upcoming assessments, recent activity and optional rank/announcement data.
2. The principal card offers the next learning continuation. Separate cards show upcoming deadlines and scheduled course events.
3. The learner opens the my-learning area to view enrolled, in-progress and completed work; each state links to the correct launch or result location.
4. The dashboard keeps failed data panels retryable rather than blocking all other panels.

## States and actions

- No current learning: the continuation card offers an empty/onboarding state.
- Upcoming/calendar panels have independent loading and error/retry states.
- Completed items point to result history; not-started items point to the learning collection; unavailable items do not pretend to be launchable.

## Rules and actors

Only the learner’s own data appears. Product state is composed from several service queries; exact transition rules are service-owned. GoSkillUp should preserve its server summary and explicit enrolment lifecycle while adopting this journey and independent panel resilience.

