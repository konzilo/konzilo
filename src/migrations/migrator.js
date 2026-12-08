// The machine account a site's migration steps save with (ADR 0091), which the builder alone holds
// the credential of, and which a form's *History* names as the steps themselves. It imports nothing,
// so that the editor's code in the browser knows it too.
export const MIGRATOR = 'migrator';
