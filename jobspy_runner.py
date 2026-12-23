"""jobspy_runner.py — run one JobSpy search, print the postings as JSON.

Called by scan-jobspy.mjs: argv[1] is a JSON object of scrape_jobs kwargs.
Prints a JSON array to stdout; JobSpy's own logs go to stderr.
"""
import json
import sys

from jobspy import scrape_jobs

COLUMNS = ["site", "job_url", "job_url_direct", "title", "company", "location",
           "date_posted", "is_remote", "min_amount", "max_amount", "currency", "interval", "description"]

kwargs = json.loads(sys.argv[1])
kwargs.setdefault("verbose", 0)
df = scrape_jobs(**kwargs)
df = df[[c for c in COLUMNS if c in df.columns]]
print(df.to_json(orient="records", date_format="iso"))
