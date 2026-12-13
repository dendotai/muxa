// No Node.js import: `@den-ai/muxa/parser` exports `imageTabName`, and a browser loads that export

/** The last part of an image's name, after a registry host that can hold a `:port` */
export function imageParts(image: string): { name: string; tag?: string; digest?: string } {
  const [fullName = image, digest] = image.split("@");
  const [name = fullName, tag] = fullName.slice(fullName.lastIndexOf("/") + 1).split(":");
  return { name, tag, digest };
}

/** The tab name of an image: the last part of its name, with no tag or digest */
export function imageTabName(image: string): string {
  return imageParts(image).name || image;
}
