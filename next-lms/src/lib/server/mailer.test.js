jest.mock("nodemailer", () => ({
  __esModule: true,
  default: { createTransport: jest.fn() },
}));

import nodemailer from "nodemailer";
import { sendEnrollmentSuccessEmail, sendNewsletterSubscriptionNotification } from "./mailer";

describe("mailer", () => {
  const sendMail = jest.fn();

  beforeEach(() => {
    sendMail.mockReset().mockResolvedValue({ messageId: "mock-message" });
    nodemailer.createTransport.mockReturnValue({ sendMail });
    jest.replaceProperty(process, "env", {
      ...process.env,
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: "587",
      SMTP_FROM: "noreply@example.test",
    });
    delete process.env.RESEND_API_KEY;
  });

  afterEach(() => jest.restoreAllMocks());

  test("uses the mocked SMTP transport without changing the mailer wrapper API", async () => {
    await sendEnrollmentSuccessEmail({
      to: "learner@example.test",
      courseName: "Course",
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "learner@example.test" }),
    );
  });

  test("escapes all newsletter HTML interpolations and keeps the text part readable", async () => {
    await sendNewsletterSubscriptionNotification({
      notifyTo: "configured@example.test",
      subscriberEmail: "<subscriber>&@example.test",
      source: '<img src=x alt="test">\'',
    });
    const [{ html, text }] = sendMail.mock.calls[0];
    expect(html).toContain("&lt;subscriber&gt;&amp;@example.test");
    expect(html).toContain("&lt;img src=x alt=&quot;test&quot;&gt;&#39;");
    expect(html).not.toContain("<img");
    expect(text).toContain("<subscriber>&@example.test");
  });
});
