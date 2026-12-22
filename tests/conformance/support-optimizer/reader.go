package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
)

type window struct {
	Start string `json:"start"`
	End   string `json:"end"`
}
type limiting struct {
	Purl    string `json:"purl"`
	Version string `json:"version"`
	End     string `json:"end"`
}
type tuple struct {
	Identity          string   `json:"identity"`
	GuaranteedDays    int      `json:"guaranteedDays"`
	Window            window   `json:"window"`
	LimitingComponent limiting `json:"limitingComponent"`
}
type unknown struct {
	Version string `json:"version"`
	Reason  string `json:"reason"`
}
type query struct {
	AsOf    string `json:"asOf"`
	MinDays int    `json:"minDays"`
}
type document struct {
	SchemaVersion string    `json:"schemaVersion"`
	Query         query     `json:"query"`
	Status        string    `json:"status"`
	Reason        string    `json:"reason"`
	Complete      bool      `json:"complete"`
	Best          *tuple    `json:"best"`
	Ranked        []tuple   `json:"ranked"`
	Unknown       []unknown `json:"unknown"`
	Conflicts     []any     `json:"conflicts"`
	VisitedStates int       `json:"visitedStates"`
}
type expected struct {
	SchemaVersion   string   `json:"schemaVersion"`
	AsOf            string   `json:"asOf"`
	MinDays         int      `json:"minDays"`
	Status          string   `json:"status"`
	Complete        bool     `json:"complete"`
	BestIdentity    string   `json:"bestIdentity"`
	BestDays        int      `json:"bestDays"`
	LimitingPurl    string   `json:"limitingPurl"`
	LimitingVersion string   `json:"limitingVersion"`
	LimitingEnd     string   `json:"limitingEnd"`
	WindowStart     string   `json:"windowStart"`
	WindowEnd       string   `json:"windowEnd"`
	RankedCount     int      `json:"rankedCount"`
	RankedDays      []int    `json:"rankedDays"`
	UnknownReasons  []string `json:"unknownReasons"`
	UnknownVersion  string   `json:"unknownVersion"`
	ConflictCount   int      `json:"conflictCount"`
	VisitedStates   int      `json:"visitedStates"`
}

func fail(message string) {
	fmt.Fprintln(os.Stderr, message)
	os.Exit(1)
}

func main() {
	dir := "."
	if len(os.Args) > 1 {
		dir = os.Args[1]
	}
	var doc document
	var exp expected
	data, err := os.ReadFile(filepath.Join(dir, "positive.json"))
	if err != nil {
		panic(err)
	}
	if err := json.Unmarshal(data, &doc); err != nil {
		panic(err)
	}
	data, err = os.ReadFile(filepath.Join(dir, "expected.json"))
	if err != nil {
		panic(err)
	}
	if err := json.Unmarshal(data, &exp); err != nil {
		panic(err)
	}
	if doc.SchemaVersion != exp.SchemaVersion || doc.Status != exp.Status || doc.Complete != exp.Complete {
		fail("header mismatch")
	}
	if strings.TrimSpace(doc.Reason) == "" {
		fail("reason is empty")
	}
	if doc.Query.AsOf != exp.AsOf || doc.Query.MinDays != exp.MinDays {
		fail("query mismatch")
	}
	if doc.Best == nil {
		fail("best is missing")
	}
	if doc.Best.Identity != exp.BestIdentity || doc.Best.GuaranteedDays != exp.BestDays {
		fail("best summary mismatch")
	}
	if doc.Best.Window.Start != exp.WindowStart || doc.Best.Window.End != exp.WindowEnd {
		fail("best window mismatch")
	}
	if doc.Best.LimitingComponent.Purl != exp.LimitingPurl ||
		doc.Best.LimitingComponent.Version != exp.LimitingVersion ||
		doc.Best.LimitingComponent.End != exp.LimitingEnd {
		fail("limiting component mismatch")
	}
	if len(doc.Ranked) != exp.RankedCount {
		fail("ranked count mismatch")
	}
	days := make([]int, len(doc.Ranked))
	for index, item := range doc.Ranked {
		days[index] = item.GuaranteedDays
	}
	if !reflect.DeepEqual(days, exp.RankedDays) {
		fail("ranked days mismatch")
	}
	reasons := make([]string, len(doc.Unknown))
	for index, item := range doc.Unknown {
		reasons[index] = item.Reason
	}
	if !reflect.DeepEqual(reasons, exp.UnknownReasons) {
		fail("unknown reasons mismatch")
	}
	if len(doc.Unknown) == 0 || doc.Unknown[0].Version != exp.UnknownVersion {
		fail("unknown version mismatch")
	}
	if len(doc.Conflicts) != exp.ConflictCount {
		fail("conflict count mismatch")
	}
	if doc.VisitedStates != exp.VisitedStates {
		fail("visited states mismatch")
	}
	fmt.Println("ok support-optimizer go")
}
