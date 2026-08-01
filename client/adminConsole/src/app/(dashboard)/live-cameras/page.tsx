'use client';
import { useEffect, useState } from 'react';
import api from '@/lib/api';
import CameraTile from './CameraTile';

interface Camera { id: number; name: string; status: string }

export default function LiveCamerasPage() {
  const [cameras, setCameras] = useState<Camera[]>([]);

  useEffect(() => {
    api.get<Camera[]>('/api/cameras').then(r => setCameras(r.data));
  }, []);

  const mediaUrl = process.env.NEXT_PUBLIC_MEDIA_URL || '';

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">Live Cameras</h1>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {cameras.map(c => (
          <CameraTile key={c.id} cameraId={c.id} cameraName={c.name} mediaUrl={mediaUrl} />
        ))}
      </div>
      {cameras.length === 0 && <p className="text-gray-400 text-sm">No cameras configured yet.</p>}
    </div>
  );
}
