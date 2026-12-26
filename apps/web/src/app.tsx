import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { RequireAuth } from './components/RequireAuth';
import { ChangePasswordPage } from './components/ChangePassword';
import { LoginPage } from './pages/LoginPage';
import { PublicHomePage } from './pages/PublicHomePage';
import { ShowcasePostPage } from './pages/ShowcasePostPage';
import { RegisterPage } from './pages/RegisterPage';
import { KioskLoginPage } from './pages/kiosk/KioskLoginPage';
import { KioskShell } from './pages/kiosk/KioskShell';
import { SharedReportPage } from './pages/v2/SharedReportPage';
import { SharedDigestPage } from './pages/v2/SharedDigestPage';
import { PublicLabPage } from './pages/v2/PublicLabPage';
import { ConsentSignPage } from './pages/v2/ConsentSignPage';

// 加载加速：首屏关键页与布局保持静态导入，其余页面按需加载。
// 这样编辑器（仅成果/报告编辑用）与主后台代码不再进入首屏 modulepreload。
const AdminRegistrationsPage = lazy(() =>
  import('./pages/admin/AdminRegistrationsPage').then((m) => ({ default: m.AdminRegistrationsPage })),
);
const AdminHomePage = lazy(() =>
  import('./pages/admin/AdminHomePage').then((m) => ({ default: m.AdminHomePage })),
);
const AdminReservationsPage = lazy(() =>
  import('./pages/admin/AdminReservationsPage').then((m) => ({ default: m.AdminReservationsPage })),
);
const AdminRequestsPage = lazy(() =>
  import('./pages/admin/AdminRequestsPage').then((m) => ({ default: m.AdminRequestsPage })),
);
const AdminLabsPage = lazy(() =>
  import('./pages/admin/AdminLabsPage').then((m) => ({ default: m.AdminLabsPage })),
);
const AdminCoursesPage = lazy(() =>
  import('./pages/admin/AdminCoursesPage').then((m) => ({ default: m.AdminCoursesPage })),
);
const AdminShowcasesPage = lazy(() =>
  import('./pages/admin/AdminShowcasesPage').then((m) => ({ default: m.AdminShowcasesPage })),
);
const AdminExportPage = lazy(() =>
  import('./pages/admin/AdminExportPage').then((m) => ({ default: m.AdminExportPage })),
);
const AdminMigrationPage = lazy(() =>
  import('./pages/admin/AdminMigrationPage').then((m) => ({ default: m.AdminMigrationPage })),
);
const AdminRecycleBinPage = lazy(() =>
  import('./pages/admin/AdminRecycleBinPage').then((m) => ({ default: m.AdminRecycleBinPage })),
);
const AdminMailPage = lazy(() =>
  import('./pages/admin/AdminMailPage').then((m) => ({ default: m.AdminMailPage })),
);
const AdminAiPage = lazy(() =>
  import('./pages/admin/AdminAiPage').then((m) => ({ default: m.AdminAiPage })),
);
const AdminUsersPage = lazy(() =>
  import('./pages/admin/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage })),
);
const AdminFeedbackPage = lazy(() =>
  import('./pages/admin/AdminFeedbackPage').then((m) => ({ default: m.AdminFeedbackPage })),
);
const FeedbackPage = lazy(() =>
  import('./pages/FeedbackPage').then((m) => ({ default: m.FeedbackPage })),
);
const MailSettingsPage = lazy(() =>
  import('./pages/MailSettingsPage').then((m) => ({ default: m.MailSettingsPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const TeacherSchedulePage = lazy(() =>
  import('./pages/teacher/TeacherSchedulePage').then((m) => ({ default: m.TeacherSchedulePage })),
);
const TeacherReservationNewPage = lazy(() =>
  import('./pages/teacher/TeacherReservationNewPage').then((m) => ({ default: m.TeacherReservationNewPage })),
);
const TeacherRequestNewPage = lazy(() =>
  import('./pages/teacher/TeacherRequestNewPage').then((m) => ({ default: m.TeacherRequestNewPage })),
);
const TeacherShowcasesPage = lazy(() =>
  import('./pages/teacher/TeacherShowcasesPage').then((m) => ({ default: m.TeacherShowcasesPage })),
);
const TeacherRecycleBinPage = lazy(() =>
  import('./pages/teacher/TeacherRecycleBinPage').then((m) => ({ default: m.TeacherRecycleBinPage })),
);
const TeacherMyClassesPage = lazy(() =>
  import('./pages/teacher/TeacherMyClassesPage').then((m) => ({ default: m.TeacherMyClassesPage })),
);
const TeacherActivityNoticePage = lazy(() =>
  import('./pages/teacher/TeacherActivityNoticePage').then((m) => ({ default: m.TeacherActivityNoticePage })),
);
const TeacherActivitiesPage = lazy(() =>
  import('./pages/teacher/TeacherActivitiesPage').then((m) => ({ default: m.TeacherActivitiesPage })),
);
const TeacherActivityDetailPage = lazy(() =>
  import('./pages/teacher/TeacherActivityDetailPage').then((m) => ({ default: m.TeacherActivityDetailPage })),
);
const StudentActivitiesPage = lazy(() =>
  import('./pages/student/StudentActivitiesPage').then((m) => ({ default: m.StudentActivitiesPage })),
);
const StudentActivityDetailPage = lazy(() =>
  import('./pages/student/StudentActivityDetailPage').then((m) => ({ default: m.StudentActivityDetailPage })),
);
const AdminActivitiesPage = lazy(() =>
  import('./pages/admin/AdminActivitiesPage').then((m) => ({ default: m.AdminActivitiesPage })),
);
const StudentHomePage = lazy(() =>
  import('./pages/student/StudentHomePage').then((m) => ({ default: m.StudentHomePage })),
);
const StudentRequestNewPage = lazy(() =>
  import('./pages/student/StudentRequestNewPage').then((m) => ({ default: m.StudentRequestNewPage })),
);
const StudentCoursesPage = lazy(() =>
  import('./pages/student/StudentCoursesPage').then((m) => ({ default: m.StudentCoursesPage })),
);
const StudentShowcasesPage = lazy(() =>
  import('./pages/student/StudentShowcasesPage').then((m) => ({ default: m.StudentShowcasesPage })),
);
const StudentMyShowcasesPage = lazy(() =>
  import('./pages/student/StudentMyShowcasesPage').then((m) => ({ default: m.StudentMyShowcasesPage })),
);
const StudentRecycleBinPage = lazy(() =>
  import('./pages/student/StudentRecycleBinPage').then((m) => ({ default: m.StudentRecycleBinPage })),
);
const KioskCoursesPage = lazy(() =>
  import('./pages/kiosk/KioskCoursesPage').then((m) => ({ default: m.KioskCoursesPage })),
);
const KioskEnrollmentsPage = lazy(() =>
  import('./pages/kiosk/KioskEnrollmentsPage').then((m) => ({ default: m.KioskEnrollmentsPage })),
);
const ProjectDetailPage = lazy(() =>
  import('./pages/v2/ProjectDetailPage').then((m) => ({ default: m.ProjectDetailPage })),
);
const V2HubPage = lazy(() =>
  import('./pages/v2/V2HubPage').then((m) => ({ default: m.V2HubPage })),
);
const V2GuidePage = lazy(() =>
  import('./pages/v2/V2GuidePage').then((m) => ({ default: m.V2GuidePage })),
);
const LabFloorPlanPage = lazy(() =>
  import('./pages/v2/LabFloorPlanPage').then((m) => ({ default: m.LabFloorPlanPage })),
);
const ClassPortraitPage = lazy(() =>
  import('./pages/v2/ClassPortraitPage').then((m) => ({ default: m.ClassPortraitPage })),
);
const StudentShowcasesReviewPage = lazy(() =>
  import('./pages/v2/StudentShowcasesReviewPage').then((m) => ({ default: m.StudentShowcasesReviewPage })),
);
const AdminShowcaseDeletionsPage = lazy(() =>
  import('./pages/admin/AdminShowcaseDeletionsPage').then((m) => ({ default: m.AdminShowcaseDeletionsPage })),
);
const AdminGuidePage = lazy(() =>
  import('./pages/admin/AdminGuidePage').then((m) => ({ default: m.AdminGuidePage })),
);

/** 懒加载页面切换时的占位：保持轻量、复用主题变量，避免白屏闪烁。 */
function PageLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: 'grid',
        placeItems: 'center',
        minHeight: '40vh',
        color: 'var(--rp-muted, #888)',
        fontSize: 14,
      }}
    >
      页面加载中…
    </div>
  );
}

export function App() {
  return (
    <Suspense fallback={<PageLoading />}>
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
        {/* V2.6.4：学生成果与公开申请审核（管理员看全部） */}
        <Route
          path="student-showcases"
          element={<StudentShowcasesReviewPage role="admin" />}
        />
        <Route path="courses" element={<AdminCoursesPage />} />
        <Route path="activities" element={<AdminActivitiesPage />} />
        <Route path="showcases" element={<AdminShowcasesPage />} />
        <Route path="feedback" element={<AdminFeedbackPage />} />
        <Route path="export" element={<AdminExportPage />} />
        <Route path="migration" element={<AdminMigrationPage />} />
        <Route path="ai" element={<AdminAiPage />} />
        <Route path="mail" element={<AdminMailPage />} />
        {/* V2.7.10：分角色设置中心；系统运维已融合进来，老链接重定向避免 404 */}
        <Route path="settings" element={<SettingsPage />} />
        <Route path="settings/system" element={<Navigate to="/admin/settings" replace />} />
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
        <Route path="lab-floor-plan" element={<LabFloorPlanPage />} />
        <Route path="class-portrait" element={<ClassPortraitPage />} />
        {/* V2.6.5：成果页 —— 给本班学生记成果 + 审核公开申请 */}
        <Route path="showcases" element={<TeacherShowcasesPage />} />
        {/* V2.6.5：我教的班 —— 确认自己的任教班级归属 */}
        <Route path="my-classes" element={<TeacherMyClassesPage />} />
        {/* 活动通知：转发区教科院 AI 教学案例征集，供教师查看与下载材料 */}
        <Route path="activity" element={<TeacherActivityNoticePage />} />
        {/* 活动与比赛：教师查看面向老师的活动通知 */}
        <Route path="activities" element={<TeacherActivitiesPage />} />
        <Route path="activities/:id" element={<TeacherActivityDetailPage />} />
        {/* V2.6.4：学生成果与公开申请审核（老师只看本班学生） */}
        <Route
          path="student-showcases"
          element={<StudentShowcasesReviewPage role="teacher" />}
        />
        <Route path="feedback" element={<FeedbackPage />} />
        <Route path="recycle-bin" element={<TeacherRecycleBinPage />} />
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
        <Route path="settings" element={<SettingsPage />} />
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
        <Route path="activities" element={<StudentActivitiesPage />} />
        <Route path="activities/:id" element={<StudentActivityDetailPage />} />
        <Route path="lab-floor-plan" element={<LabFloorPlanPage />} />
        {/* V2.6.5：学生可以看自己班的成长画像（后端只给这一班，逐人明细隐藏） */}
        <Route path="class-portrait" element={<ClassPortraitPage mode="student" />} />
        <Route path="showcases" element={<StudentShowcasesPage />} />
        {/* V2.6.4：学生专属成果页（申请公开 / 看审核状态与驳回原因） */}
        <Route path="my-showcases" element={<StudentMyShowcasesPage />} />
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
        <Route path="settings" element={<SettingsPage />} />
        <Route path="settings/mail" element={<MailSettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  );
}
