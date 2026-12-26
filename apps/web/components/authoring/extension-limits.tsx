export function ExtensionLimits({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="space-y-2 border-t pt-4">
      <h3 className="type-title">{title}</h3>
      <ul className="type-ui text-muted-foreground list-disc space-y-1 pl-6 leading-relaxed">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  )
}
