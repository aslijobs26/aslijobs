import { Router } from "express";
import operationsAuthRouter from "./auth/operations-auth.routes.js";
import operationsAuditRouter from "./audit/operations-audit.routes.js";
import operationsCandidatesRouter from "./candidates/operations-candidates.routes.js";
import operationsDepartmentsRouter from "./departments/operations-departments.routes.js";
import operationsEmployersRouter from "./employers/operations-employers.routes.js";
import operationsJobsRouter from "./jobs/operations-jobs.routes.js";
import operationsRegistrationAwarenessRouter from "./registration-awareness/operations-registration-awareness.routes.js";
import operationsOrganizationRouter from "./organization/operations-organization.routes.js";
import operationsPermissionsRouter from "./roles/operations-permissions.routes.js";
import operationsRolesRouter from "./roles/operations-roles.routes.js";
import operationsTeamRouter from "./team/operations-team.routes.js";
import operationsVerificationsRouter from "./verifications/operations-verifications.routes.js";
import operationsPlacementsRouter from "./placements/operations-placements.routes.js";
import operationsWorkRouter from "./work/operations-work.routes.js";
import operationsDashboardRouter from "./dashboard/operations-dashboard.routes.js";
import operationsAnalyticsRouter from "./analytics/operations-analytics.routes.js";
import operationsTeamsRouter from "./teams/operations-teams.routes.js";
import operationsSettingsRouter from "./organization/operations-settings.routes.js";
import operationsWhatsAppInboxRouter from "./whatsapp-inbox/operations-whatsapp-inbox.routes.js";
import operationsWebsiteKnowledgeRouter from "./website-knowledge/operations-website-knowledge.routes.js";
import operationsChatbotRouter from "./chatbot/operations-chatbot.routes.js";
import operationsSubscriptionsRouter from "./subscriptions/operations-subscriptions.routes.js";
import { hireAssistAdminRouter } from "../hire-assist/hire-assist.admin.routes.js";
import {
  blogAdminRouter,
  blogCategoryAdminRouter,
  blogTagAdminRouter,
} from "../blogs/blog.admin.routes.js";
import { videoAdminRouter } from "../videos/video.routes.js";

export const operationsRouter = Router();

operationsRouter.use("/auth", operationsAuthRouter);
operationsRouter.use("/dashboard", operationsDashboardRouter);
operationsRouter.use("/analytics", operationsAnalyticsRouter);
operationsRouter.use("/employers", operationsEmployersRouter);
operationsRouter.use("/candidates", operationsCandidatesRouter);
operationsRouter.use("/jobs", operationsJobsRouter);
operationsRouter.use("/placements", operationsPlacementsRouter);
operationsRouter.use("/work", operationsWorkRouter);
operationsRouter.use("/verifications", operationsVerificationsRouter);
operationsRouter.use("/team", operationsTeamRouter);
operationsRouter.use("/teams", operationsTeamsRouter);
operationsRouter.use("/organization", operationsOrganizationRouter);
operationsRouter.use("/settings", operationsSettingsRouter);
operationsRouter.use("/roles", operationsRolesRouter);
operationsRouter.use("/permissions", operationsPermissionsRouter);
operationsRouter.use("/departments", operationsDepartmentsRouter);
operationsRouter.use("/audit-log", operationsAuditRouter);
operationsRouter.use(
  "/registration-awareness",
  operationsRegistrationAwarenessRouter,
);
operationsRouter.use("/whatsapp-inbox", operationsWhatsAppInboxRouter);
operationsRouter.use("/website-knowledge", operationsWebsiteKnowledgeRouter);
operationsRouter.use("/chatbot", operationsChatbotRouter);
operationsRouter.use("/subscriptions", operationsSubscriptionsRouter);
operationsRouter.use("/hire-assist", hireAssistAdminRouter);
operationsRouter.use("/blogs", blogAdminRouter);
operationsRouter.use("/blog-categories", blogCategoryAdminRouter);
operationsRouter.use("/blog-tags", blogTagAdminRouter);
operationsRouter.use("/videos", videoAdminRouter);

export default operationsRouter;
