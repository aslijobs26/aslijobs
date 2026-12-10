import { Router } from "express";
import analyticsEventRouter from "../modules/analytics/analytics-event.routes.js";
import languageRegionRouter from "../modules/geo/language-region.routes.js";
import applicationRouter from "../modules/applications/application.routes.js";
import authRouter from "../modules/auth/auth.routes.js";
import employerRouter from "../modules/employers/employer.routes.js";
import jobSeekerRouter from "../modules/job-seekers/job-seeker.routes.js";
import jobRouter from "../modules/jobs/job.routes.js";
import notificationRouter from "../modules/notifications/notification.routes.js";
import operationsRouter from "../modules/operations/operations.routes.js";
import paymentRouter from "../modules/payments/payment.routes.js";
import resumeRouter from "../modules/resumes/resume.routes.js";
import savedCandidateRouter from "../modules/saved-candidates/saved-candidate.routes.js";
import savedJobRouter from "../modules/saved-jobs/saved-job.routes.js";
import subscriptionRouter from "../modules/subscriptions/subscription.routes.js";
import teamRouter from "../modules/team/team.routes.js";
import whatsappRouter from "../modules/whatsapp/whatsapp.routes.js";
import hireAssistRouter from "../modules/hire-assist/hire-assist.routes.js";
import blogPublicRouter from "../modules/blogs/blog.routes.js";
import { aiConnectApiRouter } from "../modules/mcp-oauth/mcp-oauth.routes.js";
import { videoPublicRouter } from "../modules/videos/video.routes.js";
import chatbotRouter from "../modules/chatbot/chatbot.routes.js";

const apiRouter = Router();

apiRouter.use("/auth", authRouter);
apiRouter.use("/employers", employerRouter);
apiRouter.use("/jobs", jobRouter);
// AI app (ChatGPT / Claude) account connection, used by the website /connect page.
apiRouter.use("/jobseekers/ai-connect", aiConnectApiRouter);
apiRouter.use("/jobseekers", jobSeekerRouter);
apiRouter.use("/resumes", resumeRouter);
apiRouter.use("/applications", applicationRouter);
apiRouter.use("/saved-jobs", savedJobRouter);
apiRouter.use("/saved-candidates", savedCandidateRouter);
apiRouter.use("/notifications", notificationRouter);
apiRouter.use("/team", teamRouter);
apiRouter.use("/analytics", analyticsEventRouter);
apiRouter.use("/geo", languageRegionRouter);
apiRouter.use("/operations", operationsRouter);
apiRouter.use("/whatsapp", whatsappRouter);
apiRouter.use("/hire-assist", hireAssistRouter);
apiRouter.use("/blogs", blogPublicRouter);
apiRouter.use("/videos", videoPublicRouter);
apiRouter.use("/subscriptions", subscriptionRouter);
apiRouter.use("/payments", paymentRouter);
// Website chat assistant; on/off, providers and caps are managed in the operations dashboard.
apiRouter.use("/chatbot", chatbotRouter);

export default apiRouter;
