import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, Text, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';

import { tasksByStatus } from '@/features/tasks/logic';
import { STATUS_LABEL, STATUSES, type Project, type Task, type TaskStatus } from '@/features/tasks/types';
import { useTheme } from '@/providers/ThemeProvider';
import { radius, spacing } from '@/theme/colors';

import { TaskCard } from './TaskCard';

const GAP = 12;
const PAD = 16;

type Drag = { task: Task; x: number; y: number; col: number };

type Props = {
  tasks: Task[];
  projects: Map<string, Project>;
  nameOf: (id: string) => string;
  onOpen: (id: string) => void;
  onMove: (id: string, status: TaskStatus) => void;
};

/**
 * Kanban board. Press and hold a card, then drag it onto another column and let go.
 * Tapping a card opens it (where the status can also be changed with buttons).
 */
export function Board({ tasks, projects, nameOf, onOpen, onMove }: Props) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const colWidth = Math.min(320, Math.round((width - PAD * 2) * 0.78));
  const grouped = tasksByStatus(tasks);

  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  // Window position of the board: kept in a ref for event handlers and in state for drawing.
  const origin = useRef({ x: 0, y: 0, w: width });
  const [originView, setOriginView] = useState({ x: 0, y: 0, w: width });
  const scrollX = useRef(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);

  const measure = () => {
    rootRef.current?.measureInWindow((x: number, y: number, w: number) => {
      origin.current = { x, y, w };
      setOriginView({ x, y, w });
    });
  };

  const columnAt = (pageX: number): number => {
    const rel = pageX - origin.current.x + scrollX.current - PAD;
    return Math.max(0, Math.min(STATUSES.length - 1, Math.floor(rel / (colWidth + GAP))));
  };

  const begin = (task: Task, pageX: number, pageY: number) => {
    measure();
    const next = { task, x: pageX, y: pageY, col: columnAt(pageX) };
    dragRef.current = next;
    setDrag(next);
  };
  const move = (pageX: number, pageY: number) => {
    const cur = dragRef.current;
    if (!cur) return;
    const next = { ...cur, x: pageX, y: pageY, col: columnAt(pageX) };
    dragRef.current = next;
    setDrag(next);
  };
  const finish = (pageX: number, pageY: number) => {
    const cur = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!cur) return;
    const status = STATUSES[columnAt(pageX)]!;
    void pageY;
    if (status !== cur.task.status) onMove(cur.task.id, status);
  };
  const cancel = () => {
    dragRef.current = null;
    setDrag(null);
  };

  // Scroll sideways when the finger is near the screen edge during a drag.
  useEffect(() => {
    if (!drag) return;
    const id = setInterval(() => {
      const cur = dragRef.current;
      if (!cur) return;
      const left = cur.x - origin.current.x;
      const step = left < 56 ? -14 : left > origin.current.w - 56 ? 14 : 0;
      if (step !== 0) {
        const max = STATUSES.length * (colWidth + GAP) + PAD * 2 - origin.current.w;
        const target = Math.max(0, Math.min(max, scrollX.current + step));
        scrollRef.current?.scrollTo({ x: target, animated: false });
        scrollX.current = target;
      }
    }, 16);
    return () => clearInterval(id);
  }, [drag !== null, colWidth]); // eslint-disable-line react-hooks/exhaustive-deps

  const hoverCol = drag ? drag.col : -1;

  return (
    <View ref={rootRef} style={{ flex: 1 }} onLayout={(_e: LayoutChangeEvent) => measure()}>
      <ScrollView
        ref={scrollRef}
        horizontal
        scrollEnabled={!drag}
        showsHorizontalScrollIndicator={false}
        onScroll={(e) => {
          scrollX.current = e.nativeEvent.contentOffset.x;
        }}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: PAD, gap: GAP, paddingBottom: 96 }}
      >
        {STATUSES.map((status, i) => (
          <View
            key={status}
            style={{
              width: colWidth,
              backgroundColor: hoverCol === i ? colors.accentSoft : colors.surfaceAlt,
              borderRadius: radius.lg,
              padding: spacing.sm + 2,
              borderWidth: hoverCol === i ? 2 : 0,
              borderColor: colors.primary,
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6, paddingVertical: 6 }}>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>{STATUS_LABEL[status]}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 14, fontWeight: '600' }}>{grouped[status].length}</Text>
            </View>
            <ScrollView scrollEnabled={!drag} nestedScrollEnabled showsVerticalScrollIndicator={false}>
              {grouped[status].length === 0 ? (
                <Text style={{ color: colors.textMuted, textAlign: 'center', paddingVertical: spacing.xl }}>
                  Nothing here
                </Text>
              ) : null}
              {grouped[status].map((t) => (
                <View
                  key={t.id}
                  style={{ opacity: drag?.task.id === t.id ? 0.35 : 1 }}
                  onTouchMove={(e) => drag && move(e.nativeEvent.pageX, e.nativeEvent.pageY)}
                  onTouchEnd={(e) => drag && finish(e.nativeEvent.pageX, e.nativeEvent.pageY)}
                  onTouchCancel={() => drag && cancel()}
                >
                  <TaskCard
                    task={t}
                    project={projects.get(t.project_id)}
                    nameOf={nameOf}
                    showStatus={false}
                    onPress={() => onOpen(t.id)}
                    onLongPress={(e) => begin(t, e.nativeEvent.pageX, e.nativeEvent.pageY)}
                  />
                </View>
              ))}
            </ScrollView>
          </View>
        ))}
      </ScrollView>

      {drag ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: colWidth - 20,
            left: drag.x - originView.x - (colWidth - 20) / 2,
            top: drag.y - originView.y - 40,
            transform: [{ rotate: '2deg' }],
            elevation: 12,
            shadowColor: '#000',
            shadowOpacity: 0.25,
            shadowRadius: 8,
          }}
        >
          <TaskCard task={drag.task} project={projects.get(drag.task.project_id)} nameOf={nameOf} showStatus={false} />
        </View>
      ) : null}
    </View>
  );
}
