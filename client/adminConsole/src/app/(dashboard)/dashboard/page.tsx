'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';

interface Camera   { id: number; name: string; status: string }
interface Schedule {
  id: number; class_name: string; session_date: string;
  start_time: string; end_time: string; teacher_name: string;
}
interface Student { id: number; is_enrolled: number }

interface StatProps { label: string; value: number; href: string; color: string }
function Stat({ label, value, href, color }: StatProps) {
  return (
    <Link href={href} className={`${color} text-white rounded-2xl p-5 flex flex-col gap-1 hover:opacity-90 transition`}>
      <span className="text-3xl font-bold">{value}</span>
      <span className="text-sm opacity-80">{label}</span>
    </Link>
  );
}

export default function DashboardPage() {
  const [cameras,   setCameras]   = useState<Camera[]>([]);
  const [students,  setStudents]  = useState<Student[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);

  useEffect(() => {
    void (async () => {
      const [c, st, sc] = await Promise.all([
        api.get<Camera[]>('/api/cameras'),
        api.get<Student[]>('/api/students'),
        api.get<Schedule[]>('/api/schedules'),
      ]);
      setCameras(c.data);
      setStudents(st.data);
      setSchedules(sc.data);
    })();
  }, []);

  const today          = new Date().toISOString().slice(0, 10);
  const todaySchedules = schedules.filter((s: Schedule) => s.session_date?.slice(0, 10) === today);
  const onlineCams     = cameras.filter((c: Camera) => c.status === 'online');
  const enrolled       = students.filter((s: Student) => s.is_enrolled).length;

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">Admin Dashboard</h1>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <Stat label="Cameras online"    value={onlineCams.length} href="/cameras"   color="bg-green-600" />
        <Stat label="Students enrolled" value={enrolled}          href="/students"  color="bg-blue-600" />
        <Stat label="Today's sessions"  value={todaySchedules.length} href="/schedules" color="bg-indigo-600" />
        <Stat label="Total cameras"     value={cameras.length}    href="/cameras"   color="bg-gray-700" />
      </div>

      <h2 className="font-semibold text-gray-700 mb-3">Today&apos;s Schedules</h2>
      {todaySchedules.length === 0
        ? <p className="text-gray-400 text-sm mb-8">No schedules today.</p>
        : todaySchedules.map((s: Schedule) => (
          <div key={s.id} className="bg-white border rounded-xl p-4 mb-3">
            <p className="font-medium">{s.class_name}</p>
            <p className="text-sm text-gray-500">{s.teacher_name} · {s.start_time}–{s.end_time}</p>
          </div>
        ))
      }

      <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mt-4">
        {([
          { label: 'Schedules',  href: '/schedules', color: 'bg-indigo-600' },
          { label: 'Students',   href: '/students',  color: 'bg-blue-600' },
          { label: 'Teachers',   href: '/teachers',  color: 'bg-purple-600' },
          { label: 'Cameras',    href: '/cameras',   color: 'bg-green-600' },
          { label: 'Attendance', href: '/attendance',color: 'bg-orange-500' },
          { label: 'Live Cameras', href: '/live-cameras', color: 'bg-gray-800' },
        ] as const).map(item => (
          <Link key={item.href} href={item.href}
            className={`${item.color} text-white rounded-xl p-4 text-center text-sm font-medium hover:opacity-90`}>
            {item.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
