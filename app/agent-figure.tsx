import type { FloorState } from "./use-workforce";
import styles from "./agent-figure.module.css";

/**
 * One workstation: an isometric desk, a monitor whose glow follows the agent's real state,
 * and a small seated low-poly figure. Pure SVG + CSS (no 3D engine): sharp at any size,
 * cheap on iPhone. Motion is state-driven: typing only when the agent is actually running.
 */
export default function AgentFigure({ state, pulse = false, className = "" }: { state: FloorState; pulse?: boolean; className?: string }) {
  return (
    <svg className={`${styles.station} ${styles[state]} ${pulse ? styles.pulse : ""} ${className}`} viewBox="0 0 120 100" aria-hidden="true">
      <ellipse className={styles.shadow} cx="60" cy="84" rx="42" ry="9" />
      {/* desk */}
      <polygon className={styles.deskTop} points="18,62 60,45 102,62 60,79" />
      <polygon className={styles.deskLeft} points="18,62 60,79 60,87 18,70" />
      <polygon className={styles.deskRight} points="60,79 102,62 102,70 60,87" />
      {/* monitor */}
      <line className={styles.stand} x1="76" y1="52" x2="76" y2="58" />
      <polygon className={styles.bezel} points="62,52 90,40 90,22 62,34" />
      <polygon className={styles.screen} points="64,50 88,40 88,24 64,35" />
      <g className={styles.lines}>
        <line x1="67" y1="38" x2="84" y2="31" />
        <line x1="67" y1="42" x2="80" y2="37" />
        <line x1="67" y1="46" x2="83" y2="39" />
      </g>
      <polygon className={styles.glow} points="58,58 94,42 94,50 62,64" />
      {/* figure */}
      <g className={styles.figure}>
        <path className={styles.chair} d="M30 50 L38 47 L40 70 L32 73 Z" />
        <g className={styles.body}>
          <path className={styles.torso} d="M37 50 Q44 46 50 50 L52 64 Q45 68 38 65 Z" />
          <circle className={styles.head} cx="44" cy="41" r="5.6" />
          <path className={styles.rim} d="M48.6 38 A5.6 5.6 0 0 1 49 44" />
        </g>
        <g className={styles.arms}>
          <path d="M49 54 L60 60" />
          <path d="M47 58 L58 63" />
        </g>
      </g>
      <circle className={styles.pip} cx="44" cy="28" r="2.4" />
    </svg>
  );
}
