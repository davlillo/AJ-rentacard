'use client';
import {PageHeading} from '@/components/molecules/page-heading';
import {TaskBoard} from '@/components/organisms/task-board';
export function TasksScreen() {
  return <><PageHeading title="Tareas de taller"
    description="Lo que tiene asignado en el taller."/><div className="panel p-5"><TaskBoard/></div></>;
}
