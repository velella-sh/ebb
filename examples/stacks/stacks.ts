/* Small package lists for the time slider demo, written for Ebb: one Package URL and version per line. */

export const STACKS: Readonly<Record<string, string>> = {
  rails: `pkg:gem/rails 6.1.7.10
pkg:gem/puma 5.6.9
pkg:gem/pg 1.5.9
pkg:gem/devise 4.8.1
pkg:gem/sidekiq 6.5.12
pkg:gem/paperclip 6.1.0`,
  angular: `pkg:npm/%40angular/core 17.3.12
pkg:npm/%40angular/common 20.3.15
pkg:npm/%40angular/router 21.2.0
pkg:npm/rxjs 7.8.1
pkg:npm/zone.js 0.14.10
pkg:npm/core-js 2.6.12
pkg:npm/protractor 7.0.0
pkg:npm/tslint 6.1.3`,
  django: `pkg:pypi/django 3.2.25
pkg:pypi/gunicorn 21.2.0
pkg:pypi/psycopg2 2.9.9
pkg:pypi/requests 2.31.0
pkg:pypi/django-celery 3.3.1
pkg:pypi/nose 1.3.7`,
};
