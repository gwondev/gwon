import { useEffect, useRef } from "react";
import { motion, useDragControls, useReducedMotion } from "framer-motion";
import Icon from "./Icon";

// 휴대폰에서는 아래에서 올라오는 시트, 넓은 화면에서는 가운데 창.
// 손잡이를 잡고 내리면 손가락을 그대로 따라오고, 놓는 속도까지 보고 닫을지 정한다.
const SPRING = { type: "spring", bounce: 0, duration: 0.42 };
const project = (velocity) => (velocity / 1000) * (0.998 / (1 - 0.998));

export default function Sheet({ title, tone = "light", onClose, children }) {
  const dialog = useRef(null);
  const panel = useRef(null);
  const drag = useDragControls();
  const reduce = useReducedMotion();
  const wide = window.matchMedia("(min-width: 720px)").matches;

  useEffect(() => {
    const el = dialog.current;
    if (!el.open) el.showModal();
    document.documentElement.classList.add("hm-lock");
    return () => {
      document.documentElement.classList.remove("hm-lock");
      el.close();
    };
  }, []);

  const hidden = reduce ? { opacity: 0 } : wide ? { opacity: 0, scale: 0.97 } : { y: "100%" };
  const shown = reduce ? { opacity: 1 } : wide ? { opacity: 1, scale: 1 } : { y: 0 };

  return (
    <dialog
      ref={dialog}
      className="hm-dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <motion.div
        className="hm-scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, transition: { duration: 0.2 } }}
        onClick={onClose}
      />
      <motion.section
        ref={panel}
        className={`hm-sheet hm-sheet--${tone}`}
        initial={hidden}
        animate={shown}
        exit={{ ...hidden, transition: { type: "spring", bounce: 0, duration: 0.3 } }}
        transition={SPRING}
        drag={wide || reduce ? false : "y"}
        dragControls={drag}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.06, bottom: 1 }}
        onDragEnd={(_e, info) => {
          if (info.offset.y + project(info.velocity.y) > panel.current.offsetHeight / 2) onClose();
        }}
      >
        <header className="hm-sheet__bar" onPointerDown={(e) => !e.target.closest("button") && drag.start(e)}>
          <span className="hm-sheet__grip" />
          <h2>{title}</h2>
          <button type="button" className="hm-round" onClick={onClose} aria-label="닫기">
            <Icon name="close" size={18} />
          </button>
        </header>
        {children}
      </motion.section>
    </dialog>
  );
}
