'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';

interface Schedule {
  id: number;
  class_name: string;
  session_date: string;
  start_time: string;
  end_time: string;
}

interface UnknownDetection { id: number }

export default function DashboardPage() {
  const [schedules,     setSchedules]     = useState<Schedule[]>([]);
  const [unknownCount,  setUnknownCount]  = useState(0);

  useEffect(() => {
    api.get<Schedule[]>('/api/schedules').then(r => setSchedules(r.data));
    api.get<UnknownDetection[]>('/api/unknowns?status=pending').then(r => setUnknownCount(r.data.length));
  }, []);

  const today = new Date().toISOString().slice(0, 10);
  const todaySchedules = schedules.filter(s => s.session_date?.slice(0, 10) === today);

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">Dashboard</h1>

      {unknownCount > 0 && (
        <Link href="/unknowns"
          className="block bg-yellow-50 border border-yellow-300 rounded-xl p-4 mb-6 hover:bg-yellow-100">
          <p className="font-semibold text-yellow-800">
            ⚠ {unknownCount} unidentified student{unknownCount > 1 ? 's' : ''} need your attention
          </p>
          <p className="text-sm text-yellow-700 mt-1">Click to review and name them</p>
        </Link>
      )}

      <h2 className="font-semibold text-gray-700 mb-3">Today&apos;s Schedules</h2>
      {todaySchedules.length === 0
        ? <p className="text-gray-400 text-sm">No schedules for today.</p>
        : todaySchedules.map(s => (
          <Link key={s.id} href={`/attendance?schedule_id=${s.id}`}
            className="block bg-white border rounded-xl p-4 mb-3 hover:shadow transition">
            <p className="font-medium">{s.class_name}</p>
            <p className="text-sm text-gray-500">{s.start_time} – {s.end_time}</p>
          </Link>
        ))
      }

      <div className="mt-8 grid grid-cols-2 gap-4">
        {[
          { label: 'Attendance', href: '/attendance', color: 'bg-blue-600' },
          { label: 'Students',   href: '/students',   color: 'bg-gray-700' },
          { label: 'Unknowns',   href: '/unknowns',   color: 'bg-yellow-500' },
          { label: 'My Schedule',href: '/schedule',   color: 'bg-green-600' },
          { label: 'Live Cameras', href: '/live-cameras', color: 'bg-gray-900' },
        ].map(item => (
          <Link key={item.href} href={item.href}
            className={`${item.color} text-white rounded-xl p-4 text-center hover:opacity-90`}>
            {item.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
