import { Route, Routes } from 'react-router-dom';
import AppLayout from './app/AppLayout';
import Dashboard from './pages/Dashboard';
import PlansPage from './pages/PlansPage';
import YearsPage from './pages/settings/YearsPage';
import ClassesPage from './pages/settings/ClassesPage';
import StudentsPage from './pages/settings/StudentsPage';
import DataPage from './pages/DataPage';
import ProgressPage from './pages/ProgressPage';
import FitnessPage from './pages/FitnessPage';
import ProfilesPage from './pages/ProfilesPage';
import MeetPage from './pages/MeetPage';
import Meet121Page from './pages/Meet121Page';
import TeamPage from './pages/TeamPage';
import ClassDetail from './pages/ClassDetail';
import StudentDetail from './pages/StudentDetail';

export default function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Dashboard />} />

        <Route path="plans" element={<PlansPage />} />
        <Route path="progress" element={<ProgressPage />} />
        <Route path="fitness" element={<FitnessPage />} />
        <Route path="profiles" element={<ProfilesPage />} />
        <Route path="meets" element={<MeetPage />} />
        <Route path="meets/121" element={<Meet121Page />} />
        <Route path="teams" element={<TeamPage />} />

        <Route path="settings/years" element={<YearsPage />} />
        <Route path="settings/classes" element={<ClassesPage />} />
        <Route path="settings/students" element={<StudentsPage />} />
        <Route path="classes/:id" element={<ClassDetail />} />
        <Route path="students/:id" element={<StudentDetail />} />
        <Route path="data" element={<DataPage />} />

        <Route
          path="*"
          element={
            <div className="py-20 text-center text-sm text-slate-400">
              页面不存在，请从左侧导航进入。
            </div>
          }
        />
      </Route>
    </Routes>
  );
}

