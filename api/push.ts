import { sendNotification, setVapidDetails, WebPushError } from "web-push";
import type { Database } from "../db/index.js";
import type { NotificationDocument, PushSubscriptionDocument } from "../db/schema.js";

type WebPushConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

export const getWebPushConfig = (): WebPushConfig | null => {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  const subject = process.env.VAPID_SUBJECT?.trim() || "";
  if (
    !/^[A-Za-z0-9_-]{80,100}$/.test(publicKey) ||
    !/^[A-Za-z0-9_-]{40,60}$/.test(privateKey) ||
    !/^(mailto:\S+|https:\/\/\S+)$/i.test(subject)
  ) {
    return null;
  }
  return { publicKey, privateKey, subject };
};

export const sendWebPushNotification = async (
  db: Database,
  notification: NotificationDocument,
) => {
  const subscriptions = db.collection<PushSubscriptionDocument>("pushSubscriptions");
  const recipients = await subscriptions.find({ userId: notification.userId }).toArray();
  if (recipients.length === 0) return;

  const config = getWebPushConfig();
  if (!config) throw new Error("Web Push VAPID configuration is missing or invalid.");
  setVapidDetails(config.subject, config.publicKey, config.privateKey);

  const payload = JSON.stringify({
    title: notification.title.slice(0, 120),
    body: notification.message.slice(0, 240),
    url: "/?openNotifications=1",
    tag: `request-${notification.id}`,
  });

  await Promise.all(recipients.map(async subscription => {
    try {
      await sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        },
        payload,
      );
    } catch (pushError) {
      const statusCode = pushError instanceof WebPushError ? pushError.statusCode : undefined;
      if (statusCode === 404 || statusCode === 410) {
        await subscriptions.deleteOne({ id: subscription.id, userId: subscription.userId });
        return;
      }
      console.error("Web Push delivery failed.", {
        userId: notification.userId,
        statusCode,
      });
    }
  }));
};
