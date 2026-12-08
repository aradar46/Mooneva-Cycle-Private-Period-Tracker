import { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import Logger from '../services/logger';

export interface DiscreteTask {
    id: number;
    text: string;
    completed: boolean;
}

// The three starting tasks are stored in English (that is what every install already has).
// Stored text that is exactly one of them is shown in the app language; anything the user typed is shown as is.
const TUTORIAL_TASKS = [
    { text: 'This is Disguise mode', key: 'discrete.tutorial_task1' },
    { text: 'Press plus button for 2 seconds to deactivate', key: 'discrete.tutorial_task2' },
    { text: 'Tap to change the text of these 3 fake tasks', key: 'discrete.tutorial_task3' },
];

const DEFAULT_TASKS: DiscreteTask[] = TUTORIAL_TASKS.map((d, i) => ({ id: i + 1, text: d.text, completed: false }));

export const useDiscreteMode = () => {
    const { t, i18n } = useTranslation();
    const [storedTasks, setDummyTasks] = useState<DiscreteTask[]>(() => {
        try {
            const saved = localStorage.getItem('mooneva_discrete_tasks_v2');
            return saved ? JSON.parse(saved) : DEFAULT_TASKS;
        } catch (e) {
            Logger.error("Failed to parse discrete tasks", e);
            return DEFAULT_TASKS;
        }
    });

    useEffect(() => {
        localStorage.setItem('mooneva_discrete_tasks_v2', JSON.stringify(storedTasks));
    }, [storedTasks]);

    // Display only: storage keeps the English text.
    const dummyTasks = useMemo(() => storedTasks.map(task => {
        const tutorial = TUTORIAL_TASKS.find(d => d.text === task.text);
        return tutorial ? { ...task, text: t(tutorial.key, tutorial.text) } : task;
    }), [storedTasks, t, i18n.language]);

    const toggleDummyTask = (id: number) => {
        setDummyTasks(prev => prev.map(t => t.id === id ? { ...t, completed: !t.completed } : t));
    };

    const updateDummyTaskText = (id: number, text: string) => {
        setDummyTasks(prev => prev.map(t => t.id === id ? { ...t, text } : t));
    };

    const addDummyTask = () => {
        setDummyTasks(prev => [
            ...prev,
            { id: Date.now(), text: '', completed: false }
        ]);
    };

    return {
        dummyTasks,
        toggleDummyTask,
        updateDummyTaskText,
        addDummyTask
    };
};
