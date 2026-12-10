import { OperationsAuthGuard } from "../components/operations/auth/OperationsAuthGuard";
import { OperationsPermissionRouteGuard } from "../components/operations/auth/OperationsPermissionRouteGuard";
import { RolePreviewBootstrap } from "../components/operations/auth/RolePreviewBootstrap";
import { OPERATIONS_ROUTES } from "../constants/operations-routes";
import { OperationsPermissionProvider } from "../providers/operations-permission-provider";
import { OperationsCandidatesDetailPage } from "./operations-candidates-detail-page";
import { OperationsCandidatesPage } from "./operations-candidates-page";
import { OperationsDashboardPage } from "./operations-dashboard-page";
import { OperationsAttentionPage } from "./operations-attention-page";
import { OperationsHomePage } from "./operations-home-page";
import { OperationsEmployersDetailPage } from "./operations-employers-detail-page";
import { OperationsEmployersPage } from "./operations-employers-page";
import { OperationsJobsDetailPage } from "./operations-jobs-detail-page";
import { OperationsJobsPage } from "./operations-jobs-page";
import { OperationsJobsPostPage } from "./operations-jobs-post-page";
import { OperationsLoginPage } from "./operations-login-page";
import { OperationsActivityLogPage } from "./operations-activity-log-page";
import { OperationsDepartmentsPage } from "./operations-departments-page";
import { OperationsOrganizationPage } from "./operations-organization-page";
import { OperationsAnalyticsPage } from "./operations-analytics-page";
import { OperationsPlaceholderPage } from "./operations-placeholder-page";
import { OperationsSupportTicketsPage } from "./operations-support-tickets-page";
import { OperationsWhatsAppInboxPage } from "./operations-whatsapp-inbox-page";
import { OperationsRoleEditorPage } from "./operations-role-editor-page";
import { OperationsRolePreviewPage } from "./operations-role-preview-page";
import { OperationsRolesPage } from "./operations-roles-page";
import { OperationsTeamPage } from "./operations-team-page";
import { OperationsTeamDetailPage } from "./operations-team-detail-page";
import { OperationsTeamsPage } from "./operations-teams-page";
import { OperationsOrganizationSettingsPage } from "./operations-organization-settings-page";
import { OperationsPlacementDetailPage } from "./operations-placement-detail-page";
import { OperationsPlacementsListPage } from "./operations-placements-list-page";
import { OperationsPlacementsPage } from "./operations-placements-page";
import { OperationsMyWorkDetailPage } from "./operations-my-work-detail-page";
import { OperationsMyWorkPage } from "./operations-my-work-page";
import { OperationsMyWorkPerformancePage } from "./operations-my-work-performance-page";
import { OperationsVerificationReviewPage } from "./operations-verification-review-page";
import { OperationsVerificationsPage } from "./operations-verifications-page";
import { OperationsWebsiteKnowledgePage } from "./operations-website-knowledge-page";
import { OperationsChatbotPage } from "./operations-chatbot-page";
import { OperationsBlogsPage } from "./operations-blogs-page";
import { OperationsBlogEditorRoute } from "./operations-blog-editor-page";
import { OperationsBlogPreviewPage } from "./operations-blog-preview-page";
import { OperationsBlogCategoriesPage } from "./operations-blog-categories-page";
import { OperationsBlogTagsPage } from "./operations-blog-tags-page";
import { OperationsSubscriptionsPage } from "./operations-subscriptions-page";
import { OperationsVideosPage } from "./operations-videos-page";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";

function OperationsProtectedLayout() {
  return (
    <OperationsAuthGuard>
      <OperationsPermissionProvider>
        <RolePreviewBootstrap>
          <OperationsPermissionRouteGuard>
            <Outlet />
          </OperationsPermissionRouteGuard>
        </RolePreviewBootstrap>
      </OperationsPermissionProvider>
    </OperationsAuthGuard>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path={OPERATIONS_ROUTES.LOGIN} element={<OperationsLoginPage />} />
      <Route element={<OperationsProtectedLayout />}>
        <Route
          path={OPERATIONS_ROUTES.ROOT}
          element={<Navigate to={OPERATIONS_ROUTES.HOME} replace />}
        />
        <Route path={OPERATIONS_ROUTES.HOME} element={<OperationsHomePage />} />
        <Route
          path={OPERATIONS_ROUTES.DASHBOARD}
          element={<OperationsDashboardPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.MY_WORK}
          element={<OperationsMyWorkPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.MY_WORK_PERFORMANCE}
          element={<OperationsMyWorkPerformancePage />}
        />
        <Route
          path={`${OPERATIONS_ROUTES.MY_WORK}/:workItemId`}
          element={<OperationsMyWorkDetailPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.WORK_QUEUE}
          element={<OperationsAttentionPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.WHATSAPP_INBOX}
          element={<OperationsWhatsAppInboxPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.INBOX}
          element={<OperationsWhatsAppInboxPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.JOURNEY_ALERTS}
          element={<OperationsPlaceholderPage title="Journey Alerts" />}
        />
        <Route
          path={OPERATIONS_ROUTES.SUPPORT_TICKETS}
          element={<OperationsSupportTicketsPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.EMPLOYERS}
          element={<OperationsEmployersPage />}
        />
        <Route
          path={`${OPERATIONS_ROUTES.EMPLOYERS}/:employerId`}
          element={<OperationsEmployersDetailPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.CANDIDATES}
          element={<OperationsCandidatesPage />}
        />
        <Route
          path={`${OPERATIONS_ROUTES.CANDIDATES}/:jobSeekerId`}
          element={<OperationsCandidatesDetailPage />}
        />
        <Route path={OPERATIONS_ROUTES.JOBS} element={<OperationsJobsPage />} />
        <Route path={OPERATIONS_ROUTES.JOBS_POST} element={<OperationsJobsPostPage />} />
        <Route
          path={`${OPERATIONS_ROUTES.JOBS}/:jobId`}
          element={<OperationsJobsDetailPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.PLACEMENTS}
          element={<OperationsPlacementsPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.PLACEMENTS_LIST}
          element={<OperationsPlacementsListPage />}
        />
        <Route
          path={`${OPERATIONS_ROUTES.PLACEMENTS}/:placementId`}
          element={<OperationsPlacementDetailPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.VERIFICATIONS}
          element={<OperationsVerificationsPage />}
        />
        <Route
          path={`${OPERATIONS_ROUTES.VERIFICATIONS}/:employerId`}
          element={<OperationsVerificationReviewPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.ESCALATIONS}
          element={<OperationsPlaceholderPage title="Escalations" />}
        />
        <Route
          path={OPERATIONS_ROUTES.ANALYTICS}
          element={<OperationsAnalyticsPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.ORGANIZATION}
          element={<OperationsOrganizationPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.TEAM_MANAGEMENT}
          element={<OperationsTeamPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.PEOPLE}
          element={<Navigate to={OPERATIONS_ROUTES.TEAM_MANAGEMENT} replace />}
        />
        <Route
          path={`${OPERATIONS_ROUTES.TEAMS}/:teamId`}
          element={<OperationsTeamDetailPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.TEAMS}
          element={<OperationsTeamsPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.DEPARTMENTS}
          element={<OperationsDepartmentsPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.ROLES_NEW}
          element={<OperationsRoleEditorPage />}
        />
        <Route
          path={`${OPERATIONS_ROUTES.ROLES}/:roleId/edit`}
          element={<OperationsRoleEditorPage />}
        />
        <Route
          path={`${OPERATIONS_ROUTES.ROLES}/:roleId/preview`}
          element={<OperationsRolePreviewPage />}
        />
        <Route
          path={`${OPERATIONS_ROUTES.ROLES}/:roleId`}
          element={<Navigate to="edit" replace />}
        />
        <Route
          path={OPERATIONS_ROUTES.ROLES}
          element={<OperationsRolesPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.ACTIVITY_LOG}
          element={<OperationsActivityLogPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.SETTINGS}
          element={<OperationsOrganizationSettingsPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.LANGUAGES}
          element={
            <OperationsPlaceholderPage title="Languages & Localization" />
          }
        />
        <Route
          path={OPERATIONS_ROUTES.WEBSITE_KNOWLEDGE}
          element={<OperationsWebsiteKnowledgePage />}
        />
        <Route
          path={OPERATIONS_ROUTES.AI_CHATBOT}
          element={<OperationsChatbotPage />}
        />
        <Route path={OPERATIONS_ROUTES.BLOGS_NEW} element={<OperationsBlogEditorRoute />} />
        <Route path={`${OPERATIONS_ROUTES.BLOGS}/:blogId/edit`} element={<OperationsBlogEditorRoute />} />
        <Route path={`${OPERATIONS_ROUTES.BLOGS}/:blogId/preview`} element={<OperationsBlogPreviewPage />} />
        <Route path={OPERATIONS_ROUTES.BLOGS} element={<OperationsBlogsPage />} />
        <Route path={OPERATIONS_ROUTES.BLOG_CATEGORIES} element={<OperationsBlogCategoriesPage />} />
        <Route path={OPERATIONS_ROUTES.BLOG_TAGS} element={<OperationsBlogTagsPage />} />
        <Route path={OPERATIONS_ROUTES.VIDEOS} element={<OperationsVideosPage />} />
        <Route
          path={OPERATIONS_ROUTES.BUSINESS_DEVELOPMENT}
          element={
            <OperationsPlaceholderPage title="Business Development" />
          }
        />
        <Route
          path={OPERATIONS_ROUTES.PROMOTIONS_EVENTS}
          element={
            <OperationsPlaceholderPage title="Promotions & Events" />
          }
        />
        <Route
          path={OPERATIONS_ROUTES.PAYMENTS}
          element={<OperationsSubscriptionsPage />}
        />
        <Route
          path={OPERATIONS_ROUTES.TRANSACTIONS}
          element={<OperationsPlaceholderPage title="Transactions" />}
        />
        <Route
          path={OPERATIONS_ROUTES.REFUNDS}
          element={<OperationsPlaceholderPage title="Refunds" />}
        />
        <Route
          path={OPERATIONS_ROUTES.TRUST_COMPLIANCE}
          element={<OperationsPlaceholderPage title="Trust & Compliance" />}
        />
        <Route
          path={OPERATIONS_ROUTES.AUDIT_LOGS}
          element={<OperationsPlaceholderPage title="Audit Logs" />}
        />
        <Route
          path={OPERATIONS_ROUTES.POLICIES}
          element={<OperationsPlaceholderPage title="Policies & Documents" />}
        />
      </Route>
      <Route path="*" element={<Navigate to={OPERATIONS_ROUTES.LOGIN} replace />} />
    </Routes>
  );
}
