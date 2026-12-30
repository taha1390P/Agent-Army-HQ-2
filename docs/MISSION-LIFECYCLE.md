# Mission lifecycle

1. The API validates the mission objective and selected agent IDs.
2. The store creates a mission and one queued task per selected agent.
3. The caller explicitly starts the mission.
4. The runner schedules at most four tasks concurrently.
5. Each task records start time, output or error, and finish time.
6. The mission summary reports completed and failed tasks separately.

The current store is in-memory. Restarting the process loses missions and task history. A persistent database and durable queue are required before production use.
