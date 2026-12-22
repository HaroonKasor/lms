jest.mock("nodemailer", () => ({
  __esModule: true,
  default: { createTransport: jest.fn() },
}));

import nodemailer from "nodemailer";
import { sendEnrollmentSuccessEmail } from "./mailer";

describe("mailer", () => {
  test("uses the mocked SMTP transport without changing the mailer wrapper API", async () => {
    const sendMail = jest.fn().mockResolvedValue({ messageId: "mock-message" });
    nodemailer.createTransport.mockReturnValue({ sendMail });
    const previous = { ...process.env };
    process.env.SMTP_HOST = "smtp.example.test";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_USER = "mailer";
    process.env.SMTP_PASS = "secret";
    process.env.SMTP_FROM = "noreply@example.test";
    delete process.env.RESEND_API_KEY;
    await sendEnrollmentSuccessEmail({
      to: "learner@example.test",
      courseName: "Course",
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "learner@example.test" }),
    );
    process.env = previous;
  });
});
