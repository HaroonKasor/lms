# Notifications, contact and delivery flow

## Product flow

1. A learner reads in-app notifications/announcements and can transition them from unread to read, including a bulk-read action where offered.
2. Staff communication uses a separate administrative flow: select recipients, compose, preview/test and send a broadcast.
3. Public contact remains distinct from authenticated announcement delivery.

## States and rules

The product’s recipient resolution, delivery retries, audit trail and sending policy are remote-service owned. GoSkillUp should retain contact and newsletter validation, show independent loading/empty/error/read states for learner notifications, and not conflate a public form submission with authorised staff messaging.

