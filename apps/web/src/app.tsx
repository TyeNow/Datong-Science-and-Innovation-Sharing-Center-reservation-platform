import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { RequireAuth } from './components/RequireAuth';
import { ChangePasswordPage } from './components/ChangePassword';
import { LoginPage } from './pages/LoginPage';
import { PublicHomePage } from './pages/PublicHomePage';
import { ShowcasePostPage } from './pages/ShowcasePostPage';
import { RegisterPage } from './pages/RegisterPage';
import { AdminRegistrationsPage } from './pages/admin/AdminRegistrationsPage';
import { AdminHomePage } from './pages/admin/AdminHomePage';
import { AdminReservationsPage } from './pages/admin/AdminReservationsPage';
import { AdminRequestsPage } from './pages/admin/AdminRequestsPage';
import { AdminLabsPage } from './pages/admin/AdminLabsPage';
import { AdminCoursesPage } from './pages/admin/AdminCoursesPage';
import { AdminShowcasesPage } from './pages/admin/AdminShowcasesPage';
import { AdminExportPage } from './pages/admin/AdminExportPage';
import { AdminMigrationPage } from './pages/admin/AdminMigrationPage';
import { AdminRecycleBinPage } from './pages/admin/AdminRecycleBinPage';
import { AdminMailPage } from './pages/admin/AdminMailPage';
import { AdminAiPage } from './pages/admin/AdminAiPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { AdminFeedbackPage } from './pages/admin/AdminFeedbackPage';
import { FeedbackPage } from './pages/FeedbackPage';
import { MailSettingsPage } from './pages/MailSettingsPage';
import { TeacherSchedulePage } from './pages/teacher/TeacherSchedulePage';
import { TeacherReservationNewPage } from './pages/teacher/TeacherReservationNewPage';
import { TeacherRequestNewPage } from './pages/teacher/TeacherRequestNewPage';
import { TeacherLabsPage } from './pages/teacher/TeacherLabsPage';
import { StudentHomePage } from './pages/student/StudentHomePage';
import { StudentRequestNewPage } from './pages/student/StudentRequestNewPage';
import { StudentCoursesPage } from './pages/student/StudentCoursesPage';
import { StudentShowcasesPage } from './pages/student/StudentShowcasesPage';
import { StudentRecycleBinPage } from './pages/student/StudentRecycleBinPage';
import { KioskLoginPage } from './pages/kiosk/KioskLoginPage';
import { KioskShell } from './pages/kiosk/KioskShell';
import { KioskCoursesPage } from './pages/kiosk/KioskCoursesPage';
import { KioskEnrollmentsPage } from './pages/kiosk/KioskEnrollmentsPage';
import { ProjectDetailPage } from './pages/v2/ProjectDetailPage';
import { V2HubPage } from './pages/v2/V2HubPage';
import { V2GuidePage } from './pages/v2/V2GuidePage';
// V2.4.30：两个资源 / 群体视角的页面从成长工作台拆出，改为侧边栏独立入口
import { LabFloorPlanPage } from './pages/v2/LabFloorPlanPage';
import { ClassPortraitPage } from './pages/v2/ClassPortraitPage';
import { AdminShowcaseDeletionsPage } from './pages/admin/AdminShowcaseDeletionsPage';
import { AdminGuidePage } from './pages/admin/AdminGuidePage';
import { SharedReportPage } from './pages/v2/SharedReportPage';
import { SharedDigestPage } from './pages/v2/SharedDigestPage';
import { PublicLabPage } from './pages/v2/PublicLabPage';
import { ConsentSignPage } from './pages/v2/ConsentSignPage';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<PublicHomePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/showcase/:id" element={<ShowcasePostPage />} />
      <Route path="/v2/report/:token" element={<SharedReportPage />} />
      {/* 家长学期简报（凭 token，匿名可访问） */}
      <Route path="/v2/digest/:token" element={<SharedDigestPage />} />
      {/* 实验室二维码落地页（贴门口的码，匿名可访问） */}
      <Route path="/public/lab/:labId" element={<PublicLabPage />} />
      {/* 未成年人授权书（家长凭一次性链接签署或撤回，匿名可访问） */}
      <Route path="/v2/consent/:token" element={<ConsentSignPage />} />
      <Route path="/change-password" element={<ChangePasswordPage />} />
      <Route path="/kiosk/login" element={<KioskLoginPage />} />
      <Route
        path="/kiosk"
        element={
          <RequireAuth roles={['student']} kiosk>
            <KioskShell />
          </RequireAuth>
        }
      >
        <Route path="courses" element={<KioskCoursesPage />} />
        <Route path="enrollments" element={<KioskEnrollmentsPage />} />
      </Route>
      <Route
        path="/admin"
        element={
          <RequireAuth roles={['admin']}>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="home" element={<AdminHomePage />} />
        <Route path="reservations" element={<AdminReservationsPage />} />
        <Route path="requests" element={<AdminRequestsPage />} />
        <Route path="registrations" element={<AdminRegistrationsPage />} />
        <Route path="users" element={<AdminUsersPage />} />
        <Route path="labs" element={<AdminLabsPage />} />
        <Route path="lab-floor-plan" element={<LabFloorPlanPage />} />
        <Route path="class-portrait" element={<ClassPortraitPage />} />
        <Route path="courses" element={<AdminCoursesPage />} />
        <Route path="showcases" element={<AdminShowcasesPage />} />
        <Route path="feedback" element={<AdminFeedbackPage />} />
        <Route path="export" element={<AdminExportPage />} />
        <Route path="migration" element={<AdminMigrationPage />} />
        <Route path="ai" element={<AdminAiPage />} />
        <Route path="mail" element={<AdminMailPage />} />
        <Route path="recycle-bin" element={<AdminRecycleBinPage />} />
        <Route path="showcase-deletions" element={<AdminShowcaseDeletionsPage />} />
        <Route path="guide" element={<AdminGuidePage />} />
        <Route path="v2/guide" element={<V2GuidePage />} />
        <Route path="settings/mail" element={<MailSettingsPage />} />
        {/* 老 V2 独立页面已下线：旧链接/小程序路径统一落到成长工作台对应面板 */}
        <Route path="v2/projects" element={<Navigate to="/admin/v2/hub?tab=projects" replace />} />
        <Route path="v2/projects/:id" element={<ProjectDetailPage />} />
        <Route path="v2/cobuild" element={<Navigate to="/admin/v2/hub?tab=cobuild" replace />} />
        <Route path="v2/report" element={<Navigate to="/admin/v2/hub?tab=report" replace />} />
        <Route path="v2/data" element={<Navigate to="/admin/v2/hub?tab=data" replace />} />
        <Route path="v2/quick" element={<Navigate to="/admin/v2/hub?tab=quick" replace />} />
        {/* 拆出去的两个页面：老链接直接落到新地址 */}
        <Route path="v2/floorplan" element={<Navigate to="/admin/lab-floor-plan" replace />} />
        <Route path="v2/class-portrait" element={<Navigate to="/admin/class-portrait" replace />} />
        <Route path="v2/hub" element={<V2HubPage />} />
      </Route>
      <Route
        path="/teacher"
        element={
          <RequireAuth roles={['teacher']}>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="schedule" element={<TeacherSchedulePage />} />
        <Route path="reservations/new" element={<TeacherReservationNewPage />} />
        <Route path="requests/new" element={<TeacherRequestNewPage />} />
        <Route path="labs" element={<TeacherLabsPage />} />
        <Route path="lab-floor-plan" element={<LabFloorPlanPage />} />
        <Route path="class-portrait" element={<ClassPortraitPage />} />
        <Route path="feedback" element={<FeedbackPage />} />
        <Route path="showcase-deletions" element={<AdminShowcaseDeletionsPage />} />
        <Route path="guide" element={<AdminGuidePage />} />
        <Route path="v2/guide" element={<V2GuidePage />} />
        <Route path="v2/projects" element={<Navigate to="/teacher/v2/hub?tab=projects" replace />} />
        <Route path="v2/projects/:id" element={<ProjectDetailPage />} />
        <Route path="v2/cobuild" element={<Navigate to="/teacher/v2/hub?tab=cobuild" replace />} />
        <Route path="v2/report" element={<Navigate to="/teacher/v2/hub?tab=report" replace />} />
        <Route path="v2/data" element={<Navigate to="/teacher/v2/hub?tab=data" replace />} />
        <Route path="v2/quick" element={<Navigate to="/teacher/v2/hub?tab=quick" replace />} />
        <Route path="v2/floorplan" element={<Navigate to="/teacher/lab-floor-plan" replace />} />
        <Route path="v2/hub" element={<V2HubPage />} />
        <Route path="settings/mail" element={<MailSettingsPage />} />
      </Route>
      <Route
        path="/student"
        element={
          <RequireAuth roles={['student']}>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="home" element={<StudentHomePage />} />
        <Route path="requests/new" element={<StudentRequestNewPage />} />
        <Route path="courses" element={<StudentCoursesPage />} />
        <Route path="lab-floor-plan" element={<LabFloorPlanPage />} />
        <Route path="showcases" element={<StudentShowcasesPage />} />
        <Route path="recycle-bin" element={<StudentRecycleBinPage />} />
        <Route path="feedback" element={<FeedbackPage />} />
        <Route path="v2/guide" element={<V2GuidePage />} />
        <Route path="v2/projects" element={<Navigate to="/student/v2/hub?tab=projects" replace />} />
        <Route path="v2/projects/:id" element={<ProjectDetailPage />} />
        <Route path="v2/cobuild" element={<Navigate to="/student/v2/hub?tab=cobuild" replace />} />
        <Route path="v2/report" element={<Navigate to="/student/v2/hub?tab=report" replace />} />
        <Route path="v2/quick" element={<Navigate to="/student/v2/hub?tab=quick" replace />} />
        <Route path="v2/floorplan" element={<Navigate to="/student/lab-floor-plan" replace />} />
        <Route path="v2/hub" element={<V2HubPage />} />
        <Route path="settings/mail" element={<MailSettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
