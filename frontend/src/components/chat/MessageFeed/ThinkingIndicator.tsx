export default function ThinkingIndicator() {
  return (
    <div className="flex items-center gap-1 h-5" aria-label="正在思考">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-2 h-2 rounded-full bg-current opacity-60 animate-bounce"
          style={{ animationDelay: `${i * 150}ms` }}
        />
      ))}
    </div>
  );
}
