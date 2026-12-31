// Stands in for next/cache. Pages read live data on every request, so there is no cache to clear from here.
export function revalidatePath(_path: string, _type?: "layout" | "page"): void {}
