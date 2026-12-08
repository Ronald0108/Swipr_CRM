type LoadingDotsProps = {
  className?: string;
  dotClassName?: string;
};

export function LoadingDots({ className = "", dotClassName = "bg-white" }: LoadingDotsProps) {
  return (
    <div className={`flex items-center justify-center gap-2 ${className}`} aria-label="Loading" role="status">
      {Array.from({ length: 5 }, (_, index) => (
        <span
          key={index}
          className={`h-2.5 w-2.5 rounded-full ${dotClassName}`}
          style={{
            animation: "loading-dot-pulse 1.2s ease-in-out infinite",
            animationDelay: `${index * 0.14}s`,
          }}
        />
      ))}
    </div>
  );
}
